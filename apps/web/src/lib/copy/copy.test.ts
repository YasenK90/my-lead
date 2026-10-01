import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { copyLead, CopyStateError, CopyTemplateError } from "@/lib/ai/copy";
import type { Provider } from "@/lib/ai/providers";
import { db } from "@/lib/db";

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
      return { text, tokensIn: 80, tokensOut: 40 };
    },
  };
  return provider;
}

const VALID_COPY = {
  subject: "Question about hiring at {{company}}",
  body: "Hi {{first_name}}, saw your work at {{company}}. {{unsubscribe_url}} Worth a chat?",
};

let uid = "";
const createdLeadIds: string[] = [];
const createdCampaignIds: string[] = [];

async function seedLead() {
  const company = await db.company.create({
    data: { name: `CopyCo ${uid}`, domain: `copyco-${uid}.example` },
  });
  const lead = await db.lead.create({
    data: {
      companyId: company.id,
      name: "Jane Marie Doe",
      title: "VP Engineering",
      stage: "SCORED",
      email: `jane-${uid}@example.test`,
    },
  });
  createdLeadIds.push(lead.id);
  return { company, lead };
}

async function seedCampaign(subjectTemplate = "Subject for {{company}}") {
  const campaign = await db.campaign.create({
    data: {
      name: `Campaign ${uid}`,
      subjectTemplate,
      bodyTemplate: "Body for {{first_name}}",
      rubric: "Target engineering leaders",
      tone: "friendly",
    },
  });
  createdCampaignIds.push(campaign.id);
  return campaign;
}

beforeEach(() => {
  uid = randomUUID().slice(0, 8);
});

afterEach(async () => {
  await db.aiRun.deleteMany({ where: { entityId: { in: createdLeadIds } } });
  await db.contactState.deleteMany({ where: { campaignId: { in: createdCampaignIds } } });
  await db.campaign.deleteMany({ where: { id: { in: createdCampaignIds } } });
  await db.lead.deleteMany({ where: { id: { in: createdLeadIds } } });
  await db.company.deleteMany({ where: { domain: { endsWith: `${uid}.example` } } });
  createdLeadIds.length = 0;
  createdCampaignIds.length = 0;
});

describe("copyLead with mocked provider", () => {
  it("creates a DRAFTED ContactState with rendered subject/body and a SUCCEEDED copy run", async () => {
    const { lead } = await seedLead();
    const campaign = await seedCampaign();
    const provider = scriptedProvider([JSON.stringify(VALID_COPY)]);

    const result = await copyLead(lead.id, campaign.id, {
      provider: "openai",
      model: "gpt-5-nano",
      providerImpl: provider,
    });

    expect(provider.calls).toBe(1);
    expect(result.contactState.state).toBe("DRAFTED");
    expect(result.contactState.subject).toBe("Question about hiring at CopyCo " + uid);
    expect(result.contactState.body).toContain("Hi Jane,");
    expect(result.contactState.body).toContain("{{unsubscribe_url}}");

    const run = await db.aiRun.findUnique({ where: { id: result.runId } });
    expect(run).toMatchObject({
      task: "copy",
      status: "SUCCEEDED",
      entityType: "Lead",
      entityId: lead.id,
      tokensIn: 80,
      tokensOut: 40,
    });

    const persisted = await db.contactState.findUnique({
      where: { campaignId_leadId: { campaignId: campaign.id, leadId: lead.id } },
    });
    expect(persisted?.state).toBe("DRAFTED");
    expect(persisted?.subject).toBe(result.contactState.subject);
  });

  it("fails on missing template tokens BEFORE any AI call or run is recorded", async () => {
    const { lead } = await seedLead();
    const campaign = await seedCampaign("Subject for {{no_such_token}}");
    const provider = scriptedProvider([JSON.stringify(VALID_COPY)]);

    const err = await copyLead(lead.id, campaign.id, {
      provider: "openai",
      model: "gpt-5-nano",
      providerImpl: provider,
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CopyTemplateError);
    expect((err as CopyTemplateError).missingTokens).toEqual(["no_such_token"]);

    expect(provider.calls).toBe(0);
    const runs = await db.aiRun.count({ where: { entityId: lead.id, task: "copy" } });
    expect(runs).toBe(0);
    const states = await db.contactState.count({ where: { campaignId: campaign.id } });
    expect(states).toBe(0);
  });

  it("keeps a pre-existing QUEUED ContactState untouched when AI output is invalid", async () => {
    const { lead } = await seedLead();
    const campaign = await seedCampaign();
    const existing = await db.contactState.create({
      data: { campaignId: campaign.id, leadId: lead.id, state: "QUEUED" },
    });
    const provider = scriptedProvider(["not json", "still not json"]);

    await expect(
      copyLead(lead.id, campaign.id, {
        provider: "openai",
        model: "gpt-5-nano",
        providerImpl: provider,
      }),
    ).rejects.toMatchObject({ name: "InvalidAiOutputError" });

    expect(provider.calls).toBe(2);
    const persisted = await db.contactState.findUnique({ where: { id: existing.id } });
    expect(persisted?.state).toBe("QUEUED");
    expect(persisted?.subject).toBeNull();
    const runs = await db.aiRun.findMany({ where: { entityId: lead.id, task: "copy" } });
    expect(runs).toHaveLength(2);
    expect(runs.every((r) => r.status === "FAILED")).toBe(true);
  });

  it("refuses to regenerate copy over an APPROVED ContactState", async () => {
    const { lead } = await seedLead();
    const campaign = await seedCampaign();
    await db.contactState.create({
      data: {
        campaignId: campaign.id,
        leadId: lead.id,
        state: "APPROVED",
        subject: "old",
        body: "old",
        approvedAt: new Date(),
      },
    });
    const provider = scriptedProvider([JSON.stringify(VALID_COPY)]);

    await expect(
      copyLead(lead.id, campaign.id, { provider: "openai", model: "gpt-5-nano", providerImpl: provider }),
    ).rejects.toBeInstanceOf(CopyStateError);
    expect(provider.calls).toBe(1);
  });
});
