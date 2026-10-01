import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { db } from "@/lib/db";
import { loadSettings } from "@/lib/settings";
import { enrichLead } from "./enrich";
import type { Provider } from "./providers";
import {
  BudgetExceededError,
  InvalidAiOutputError,
  runJson,
  withCostTracking,
} from "./run";
import { scoreLead } from "./score";

type Scripted = Provider & { calls: number };

function scriptedProvider(responses: string[]): Scripted {
  let index = 0;
  const provider: Scripted = {
    name: "openai",
    calls: 0,
    async chat() {
      const text = responses[Math.min(index, responses.length - 1)];
      index += 1;
      provider.calls += 1;
      return { text, tokensIn: 100, tokensOut: 50 };
    },
  };
  return provider;
}

const VALID_ENRICH = {
  company: {
    name: "Acme Corp",
    industry: "Software",
    sizeBand: "51-200",
    location: "Berlin, DE",
    description: "B2B workflow automation platform.",
    website: "https://acme.example",
  },
  contact: {
    name: "Jane Doe",
    title: "VP Engineering",
    email: "jane@newco.example",
  },
  notes: "Jane leads a 40-person platform team; actively hiring backend engineers.",
  citations: [
    { claim: "Jane Doe is VP Engineering", sourceUrl: "https://boards.example.test/jobs/1" },
    { claim: "Acme Corp is a B2B workflow platform", sourceUrl: "https://boards.example.test/jobs/1" },
  ],
};

const VALID_SCORE = {
  score: 82,
  rationale: "Senior technical decision maker at an active-hiring B2B software company.",
  tags: ["engineering-leader", "active-hiring"],
  disqualifiers: [],
};

let uid = "";
const createdLeadIds: string[] = [];

async function seedLead(overrides: { stage?: "DISCOVERED" | "ENRICHED" } = {}) {
  const company = await db.company.create({
    data: { name: `Acme Test ${uid}`, domain: `acme-${uid}.example` },
  });
  const lead = await db.lead.create({
    data: {
      companyId: company.id,
      name: "Platform Engineer",
      stage: overrides.stage ?? "DISCOVERED",
      email: null,
    },
  });
  await db.leadSourceRecord.create({
    data: {
      leadId: lead.id,
      adapter: "greenhouse",
      externalId: `test-${uid}`,
      sourceUrl: "https://boards.example.test/jobs/1",
    },
  });
  createdLeadIds.push(lead.id);
  return { company, lead };
}

afterEach(async () => {
  await db.research.deleteMany({ where: { leadId: { in: createdLeadIds } } });
  await db.leadSourceRecord.deleteMany({ where: { leadId: { in: createdLeadIds } } });
  await db.lead.deleteMany({ where: { id: { in: createdLeadIds } } });
  await db.company.deleteMany({ where: { domain: { endsWith: `${uid}.example` } } });
  await db.aiRun.deleteMany({
    where: {
      OR: [{ entityId: { in: createdLeadIds } }, { entityType: "BudgetTest" }],
    },
  });
  createdLeadIds.length = 0;
});

beforeEach(() => {
  uid = randomUUID().slice(0, 8);
});

describe("enrichLead with mocked provider", () => {
  it("persists valid structured output: Research, Company, Lead, and a SUCCEEDED AiRun with cost", async () => {
    const { lead, company } = await seedLead();
    const provider = scriptedProvider([JSON.stringify(VALID_ENRICH)]);

    const result = await enrichLead(lead.id, {
      provider: "openai",
      model: "gpt-5-nano",
      providerImpl: provider,
      fetchPage: async () => "# About\nJane Doe is VP Engineering at Acme Corp.",
    });

    expect(provider.calls).toBe(1);
    expect(result.research.notes).toBe(VALID_ENRICH.notes);
    expect(result.research.citations).toHaveLength(2);
    expect(result.research.runId).toBe(result.runId);

    expect(result.company?.industry).toBe("Software");
    expect(result.company?.description).toBe("B2B workflow automation platform.");

    expect(result.lead.name).toBe("Jane Doe");
    expect(result.lead.title).toBe("VP Engineering");
    expect(result.lead.email).toBe("jane@newco.example");
    expect(result.lead.emailConfidence).toBe("PATTERN_GUESS");
    expect(result.lead.stage).toBe("ENRICHED");

    const run = await db.aiRun.findUnique({ where: { id: result.runId } });
    expect(run).toMatchObject({
      provider: "openai",
      model: "gpt-5-nano",
      task: "enrich",
      entityType: "Lead",
      entityId: lead.id,
      status: "SUCCEEDED",
      tokensIn: 100,
      tokensOut: 50,
    });
    expect(Number(run?.costUsd)).toBeGreaterThan(0);
    expect(run?.latencyMs).toBeGreaterThanOrEqual(0);
    expect(run?.finishedAt).not.toBeNull();

    const persistedResearch = await db.research.findUnique({
      where: { id: result.research.id },
    });
    expect(persistedResearch).not.toBeNull();
    expect(company.id).toBe(result.company?.id);
  });

  it("retries exactly once on invalid output, then marks both runs FAILED and persists nothing", async () => {
    const { lead } = await seedLead();
    const provider = scriptedProvider(["this is not json", "also { not json"]);

    await expect(
      enrichLead(lead.id, {
        provider: "openai",
        model: "gpt-5-nano",
        providerImpl: provider,
        fetchPage: async () => "# About\nirrelevant",
      }),
    ).rejects.toMatchObject({ name: "InvalidAiOutputError" });

    expect(provider.calls).toBe(2);

    const runs = await db.aiRun.findMany({
      where: { entityId: lead.id, task: "enrich" },
      orderBy: { createdAt: "asc" },
    });
    expect(runs).toHaveLength(2);
    for (const run of runs) {
      expect(run.status).toBe("FAILED");
      expect(run.error).toContain("invalid structured output");
    }

    const research = await db.research.findMany({ where: { leadId: lead.id } });
    expect(research).toHaveLength(0);
    const unchanged = await db.lead.findUnique({ where: { id: lead.id } });
    expect(unchanged?.stage).toBe("DISCOVERED");
    expect(unchanged?.name).toBe("Platform Engineer");
  });

  it("recovers when the retry returns valid JSON", async () => {
    const { lead } = await seedLead();
    const provider = scriptedProvider([
      "not json at all",
      JSON.stringify(VALID_ENRICH),
    ]);

    const result = await enrichLead(lead.id, {
      provider: "openai",
      model: "gpt-5-nano",
      providerImpl: provider,
      fetchPage: async () => "# About\nJane Doe is VP Engineering.",
    });

    expect(provider.calls).toBe(2);
    expect(result.lead.stage).toBe("ENRICHED");
    const runs = await db.aiRun.findMany({ where: { entityId: lead.id, task: "enrich" } });
    expect(runs).toHaveLength(2);
    expect(runs.filter((r) => r.status === "FAILED")).toHaveLength(1);
    expect(runs.filter((r) => r.status === "SUCCEEDED")).toHaveLength(1);
  });

  it("rejects non-http citation URLs at persistence time", async () => {
    const { lead } = await seedLead();
    const output = {
      ...VALID_ENRICH,
      citations: [
        { claim: "valid claim", sourceUrl: "https://boards.example.test/jobs/1" },
        { claim: "script claim", sourceUrl: "javascript:alert(1)" },
        { claim: "ftp claim", sourceUrl: "ftp://files.example.com/doc" },
        { claim: "data claim", sourceUrl: "data:text/html,x" },
      ],
    };
    const provider = scriptedProvider([JSON.stringify(output)]);

    const result = await enrichLead(lead.id, {
      provider: "openai",
      model: "gpt-5-nano",
      providerImpl: provider,
      fetchPage: async () => "# About\nJane Doe is VP Engineering.",
    });

    expect(result.research.citations).toEqual([
      { claim: "valid claim", sourceUrl: "https://boards.example.test/jobs/1" },
    ]);
    const persisted = await db.research.findUnique({
      where: { id: result.research.id },
    });
    expect(persisted?.citations).toEqual([
      { claim: "valid claim", sourceUrl: "https://boards.example.test/jobs/1" },
    ]);
  });
});

describe("scoreLead with mocked provider", () => {
  it("persists score and rationale to the lead and records a SUCCEEDED AiRun", async () => {
    const { lead } = await seedLead({ stage: "ENRICHED" });
    const provider = scriptedProvider([JSON.stringify(VALID_SCORE)]);

    const result = await scoreLead(lead.id, {
      provider: "openai",
      model: "gpt-5-nano",
      providerImpl: provider,
    });

    expect(provider.calls).toBe(1);
    expect(result.lead.score).toBe(82);
    expect(result.lead.stage).toBe("SCORED");
    const rationale = result.lead.scoreRationale as Record<string, unknown>;
    expect(rationale.rationale).toBe(VALID_SCORE.rationale);
    expect(rationale.tags).toEqual(["engineering-leader", "active-hiring"]);
    expect(rationale.runId).toBe(result.runId);

    const run = await db.aiRun.findUnique({ where: { id: result.runId } });
    expect(run).toMatchObject({ task: "score", status: "SUCCEEDED", tokensIn: 100 });
    expect(Number(run?.costUsd)).toBeGreaterThan(0);
  });
});

describe("daily budget cap", () => {
  it("blocks the call before any provider invocation when today's spend is at the cap", async () => {
    // Seed exactly the live cap: the setting is shared mutable state (E2E prep
    // raises it), so a fixed amount can fall below it and never trigger.
    const { "ai.budgetDailyUsd": cap } = await loadSettings();
    await db.aiRun.create({
      data: {
        provider: "openai",
        model: "gpt-5",
        task: "enrich",
        entityType: "BudgetTest",
        status: "SUCCEEDED",
        tokensIn: 1,
        tokensOut: 1,
        costUsd: cap,
      },
    });

    const provider = scriptedProvider([JSON.stringify(VALID_SCORE)]);
    await expect(
      withCostTracking({
        task: "score",
        entityType: "BudgetTest",
        provider: "openai",
        model: "gpt-5-nano",
        prompt: "hi",
        maxTokens: 100,
        providerImpl: provider,
      }),
    ).rejects.toBeInstanceOf(BudgetExceededError);

    expect(provider.calls).toBe(0);
    const runs = await db.aiRun.count({ where: { entityType: "BudgetTest" } });
    expect(runs).toBe(1);
  });
});

describe("runJson structured-output retry", () => {
  it("throws InvalidAiOutputError after the single retry when output stays malformed", async () => {
    const provider = scriptedProvider(["nope", "still nope"]);
    await expect(
      runJson(z.object({ ok: z.boolean() }), {
        task: "enrich",
        entityType: "BudgetTest",
        provider: "openai",
        model: "gpt-5-nano",
        prompt: "hi",
        maxTokens: 100,
        providerImpl: provider,
      }),
    ).rejects.toBeInstanceOf(InvalidAiOutputError);

    expect(provider.calls).toBe(2);
    const runs = await db.aiRun.findMany({ where: { entityType: "BudgetTest" } });
    expect(runs).toHaveLength(2);
    expect(runs.every((r) => r.status === "FAILED")).toBe(true);
  });
});
