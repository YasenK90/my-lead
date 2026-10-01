import type { ContactState } from "@/generated/prisma/client";
import type { ProviderName } from "@/lib/ai/pricing";
import type { Provider } from "@/lib/ai/providers";
import { runJson } from "@/lib/ai/run";
import { CopyOutputSchema, type CopyOutput } from "@/lib/ai/schemas";
import { buildTokenMap, renderTemplate, validateTemplateTokens } from "@/lib/copy/template";
import { db } from "@/lib/db";
import { loadSettings } from "@/lib/settings";

const COPY_MAX_TOKENS = 3000;

export class CopyTemplateError extends Error {
  constructor(public readonly missingTokens: string[]) {
    super(`template uses unknown token(s): ${missingTokens.join(", ")}`);
    this.name = "CopyTemplateError";
  }
}

export class CopyStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CopyStateError";
  }
}

export type CopyOptions = {
  provider?: ProviderName;
  model?: string;
  providerImpl?: Provider;
};

export type CopyResult = {
  contactState: ContactState;
  runId: string;
};

function buildSystemPrompt(input: {
  tone: string;
  rubric: string;
  availableTokens: string[];
}): string {
  return [
    "You are a B2B outbound copywriter. Write one personalized cold-email draft.",
    `Tone: ${input.tone}.`,
    input.rubric ? `Campaign rubric: ${input.rubric}` : "",
    "You will receive the campaign templates (subject/body structure) and the lead dossier.",
    `Personalize the copy using only these placeholder tokens: ${input.availableTokens.join(", ")} (plus reserved send-time tokens unsubscribe_url, unsubscribe_token).`,
    "You may echo a token only where it belongs; fill all other detail from the dossier — never invent facts, names, or metrics.",
    "Prefer concrete, specific language over generic sales phrasing. Subject under 120 characters. Plain text body only, no HTML, no markdown.",
    'Respond with JSON only, matching exactly this shape: {"subject": string, "body": string}.',
  ]
    .filter(Boolean)
    .join(" ");
}

function buildPrompt(input: {
  subjectTemplate: string;
  bodyTemplate: string;
  dossier: Record<string, unknown>;
}): string {
  return [
    "Subject template:",
    input.subjectTemplate,
    "",
    "Body template:",
    input.bodyTemplate,
    "",
    "Lead dossier (JSON):",
    JSON.stringify(input.dossier, null, 2),
  ].join("\n");
}

export async function copyLead(
  leadId: string,
  campaignId: string,
  opts: CopyOptions = {},
): Promise<CopyResult> {
  const [lead, campaign] = await Promise.all([
    db.lead.findUnique({ where: { id: leadId }, include: { company: true } }),
    db.campaign.findUnique({ where: { id: campaignId } }),
  ]);
  if (!lead) throw new Error(`lead not found: ${leadId}`);
  if (!campaign) throw new Error(`campaign not found: ${campaignId}`);

  const settings = await loadSettings();
  const tokens = buildTokenMap(lead, lead.company, settings);
  const missing = validateTemplateTokens(
    [campaign.subjectTemplate, campaign.bodyTemplate],
    tokens,
  );
  if (missing.length > 0) {
    throw new CopyTemplateError(missing);
  }

  const taskRef = settings["ai.taskModels"].copy;
  const provider = opts.provider ?? taskRef.provider;
  const model = opts.model ?? taskRef.model;

  const dossier = {
    lead: {
      name: lead.name,
      title: lead.title,
      email: lead.email,
      score: lead.score,
    },
    company: lead.company
      ? {
          name: lead.company.name,
          domain: lead.company.domain,
          industry: lead.company.industry,
          sizeBand: lead.company.sizeBand,
          location: lead.company.location,
          description: lead.company.description,
        }
      : null,
  };

  const { data, runId } = await runJson<CopyOutput>(CopyOutputSchema, {
    task: "copy",
    entityType: "Lead",
    entityId: leadId,
    provider,
    model,
    system: buildSystemPrompt({
      tone: campaign.tone,
      rubric: campaign.rubric,
      availableTokens: Object.keys(tokens),
    }),
    prompt: buildPrompt({
      subjectTemplate: campaign.subjectTemplate,
      bodyTemplate: campaign.bodyTemplate,
      dossier,
    }),
    maxTokens: COPY_MAX_TOKENS,
    providerImpl: opts.providerImpl,
  });

  const subject = renderTemplate(data.subject, tokens);
  const body = renderTemplate(data.body, tokens);

  const contactState = await db.$transaction(async (tx) => {
    const existing = await tx.contactState.findUnique({
      where: { campaignId_leadId: { campaignId, leadId } },
    });
    if (existing && existing.state !== "QUEUED" && existing.state !== "DRAFTED") {
      throw new CopyStateError(
        `contact state is ${existing.state}; reject it back to draft before regenerating copy`,
      );
    }
    if (existing) {
      return tx.contactState.update({
        where: { id: existing.id },
        data: { subject, body, state: "DRAFTED", rejectReason: null },
      });
    }
    return tx.contactState.create({
      data: { campaignId, leadId, subject, body, state: "DRAFTED" },
    });
  });

  return { contactState, runId };
}
