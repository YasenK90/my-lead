import type { Lead, Prisma } from "@/generated/prisma/client";
import type { ProviderName } from "@/lib/ai/pricing";
import type { Provider } from "@/lib/ai/providers";
import { runJson } from "@/lib/ai/run";
import { ScoreOutputSchema } from "@/lib/ai/schemas";
import { db } from "@/lib/db";
import { loadSettings } from "@/lib/settings";

const SCORE_MAX_TOKENS = 1200;

const SYSTEM_PROMPT = [
  "You are a B2B lead qualification analyst.",
  "Score the lead 0-100 for cold-outreach fit using the rubric below, based only on the dossier provided.",
  "Rubric: +fit of role/seniority to a B2B outreach motion, +company signals (size, industry, active hiring),",
  "-missing contact data, -consumer/personal domains, -disqualifiers (student, competitor, vendor, law-enforcement,",
  "do-not-contact jurisdictions). Strong leads score 70+, obvious mismatches below 40.",
  'Respond with JSON only, matching exactly this shape: {"score": int 0-100, "rationale": string, "tags": string[], "disqualifiers": string[]}.',
].join(" ");

export type ScoreOptions = {
  provider?: ProviderName;
  model?: string;
  providerImpl?: Provider;
};

export type ScoreResult = {
  lead: Lead;
  runId: string;
};

export async function scoreLead(
  leadId: string,
  opts: ScoreOptions = {},
): Promise<ScoreResult> {
  const lead = await db.lead.findUnique({
    where: { id: leadId },
    include: {
      company: true,
      research: { orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
  if (!lead) {
    throw new Error(`lead not found: ${leadId}`);
  }

  const settings = await loadSettings();
  const taskRef = settings["ai.taskModels"].score;
  const provider = opts.provider ?? taskRef.provider;
  const model = opts.model ?? taskRef.model;

  const latestResearch = lead.research[0] ?? null;
  const prompt = [
    `Name: ${lead.name}`,
    `Title: ${lead.title ?? "unknown"}`,
    `Email: ${lead.email ?? "none"} (confidence: ${lead.emailConfidence})`,
    `Stage: ${lead.stage}`,
    `Company: ${lead.company?.name ?? "unknown"} (${lead.company?.domain ?? "no domain"})`,
    `Industry: ${lead.company?.industry ?? "unknown"}`,
    `Company description: ${lead.company?.description ?? "none"}`,
    `Existing score: ${lead.score ?? "none"}`,
    `Research notes: ${latestResearch?.notes ?? "none"}`,
    `Research citations: ${JSON.stringify(latestResearch?.citations ?? [])}`,
  ].join("\n");

  const { data, runId } = await runJson(ScoreOutputSchema, {
    task: "score",
    entityType: "Lead",
    entityId: leadId,
    provider,
    model,
    system: SYSTEM_PROMPT,
    prompt,
    maxTokens: SCORE_MAX_TOKENS,
    providerImpl: opts.providerImpl,
  });

  const updated = await db.lead.update({
    where: { id: leadId },
    data: {
      score: data.score,
      scoreRationale: {
        rationale: data.rationale,
        tags: data.tags,
        disqualifiers: data.disqualifiers,
        runId,
      } as Prisma.InputJsonValue,
      ...(lead.stage === "DISCOVERED" || lead.stage === "ENRICHED"
        ? { stage: "SCORED" as const }
        : {}),
    },
  });

  return { lead: updated, runId };
}
