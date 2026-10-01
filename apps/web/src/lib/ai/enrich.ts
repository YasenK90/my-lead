import type { Company, Lead, Research } from "@/generated/prisma/client";
import { sanitizeCitations } from "@/lib/ai/citations";
import type { ProviderName } from "@/lib/ai/pricing";
import type { Provider } from "@/lib/ai/providers";
import { runJson } from "@/lib/ai/run";
import { EnrichOutputSchema, type EnrichOutput } from "@/lib/ai/schemas";
import { db } from "@/lib/db";
import { loadSettings } from "@/lib/settings";
import { fetchMarkdown } from "@/lib/scraper-client";

const MAX_MARKDOWN_CHARS = 20_000;
const ENRICH_MAX_TOKENS = 2500;

const SYSTEM_PROMPT = [
  "You are a B2B lead research assistant.",
  "You receive a lead, its company, and scraped page markdown from a cited source URL.",
  "Extract only facts present in the markdown. Never invent people, emails, or metrics.",
  "Every claim you output must be supported by the provided markdown; cite it with the exact source URL.",
  'Respond with JSON only, matching exactly this shape: {"company":{"name"?, "industry"?, "sizeBand"?, "location"?, "description"?, "website"?}, "contact":{"name"?, "title"?, "email"?}, "notes": string, "citations":[{"claim": string, "sourceUrl": string}]}.',
  "Omit fields you cannot support; notes must be non-empty; citations must have at least one entry.",
].join(" ");

export type EnrichOptions = {
  provider?: ProviderName;
  model?: string;
  fetchPage?: (url: string) => Promise<string>;
  providerImpl?: Provider;
};

export type EnrichResult = {
  research: Research;
  lead: Lead;
  company: Company | null;
  runId: string;
};

function buildPrompt(input: {
  lead: Lead;
  company: Company | null;
  sourceUrl: string;
  markdown: string;
}): string {
  const lines = [
    `Lead: ${input.lead.name}${input.lead.title ? ` (${input.lead.title})` : ""}`,
    `Known email: ${input.lead.email ?? "none"}`,
    `Company: ${input.company?.name ?? "unknown"} (domain: ${input.company?.domain ?? "unknown"})`,
    `Source URL: ${input.sourceUrl}`,
    "",
    "Scraped markdown:",
    input.markdown,
  ];
  return lines.join("\n");
}

export async function enrichLead(
  leadId: string,
  opts: EnrichOptions = {},
): Promise<EnrichResult> {
  const lead = await db.lead.findUnique({
    where: { id: leadId },
    include: {
      company: true,
      sourceRecords: { orderBy: { createdAt: "asc" }, take: 1 },
    },
  });
  if (!lead) {
    throw new Error(`lead not found: ${leadId}`);
  }
  const sourceUrl = lead.sourceRecords[0]?.sourceUrl ?? lead.company?.website;
  if (!sourceUrl) {
    throw new Error(`lead ${leadId} has no source URL to research`);
  }

  const settings = await loadSettings();
  const taskRef = settings["ai.taskModels"].enrich;
  const provider = opts.provider ?? taskRef.provider;
  const model = opts.model ?? taskRef.model;

  const markdown = await (opts.fetchPage ?? fetchMarkdown)(sourceUrl);
  const prompt = buildPrompt({
    lead,
    company: lead.company,
    sourceUrl,
    markdown: markdown.slice(0, MAX_MARKDOWN_CHARS),
  });

  const { data, runId } = await runJson<EnrichOutput>(EnrichOutputSchema, {
    task: "enrich",
    entityType: "Lead",
    entityId: leadId,
    provider,
    model,
    system: SYSTEM_PROMPT,
    prompt,
    maxTokens: ENRICH_MAX_TOKENS,
    providerImpl: opts.providerImpl,
  });

  const research = await db.$transaction(async (tx) => {
    const created = await tx.research.create({
      data: {
        leadId,
        runId,
        notes: data.notes,
        citations: sanitizeCitations(data.citations),
      },
    });

    if (lead.companyId) {
      const companyData: Record<string, string> = {};
      for (const field of [
        "name",
        "industry",
        "sizeBand",
        "location",
        "description",
        "website",
      ] as const) {
        const value = data.company[field];
        if (value) companyData[field] = value;
      }
      if (Object.keys(companyData).length > 0) {
        await tx.company.update({ where: { id: lead.companyId }, data: companyData });
      }
    }

    const leadData: Record<string, unknown> = {};
    if (data.contact.name) leadData.name = data.contact.name;
    if (data.contact.title) leadData.title = data.contact.title;
    if (data.contact.email && !lead.email) {
      leadData.email = data.contact.email;
      leadData.emailConfidence = "PATTERN_GUESS";
    }
    if (lead.stage === "DISCOVERED") leadData.stage = "ENRICHED";
    if (Object.keys(leadData).length > 0) {
      await tx.lead.update({ where: { id: leadId }, data: leadData });
    }

    return created;
  });

  const [updatedLead, updatedCompany] = await Promise.all([
    db.lead.findUnique({ where: { id: leadId } }),
    lead.companyId ? db.company.findUnique({ where: { id: lead.companyId } }) : null,
  ]);
  if (!updatedLead) {
    throw new Error(`lead disappeared during enrichment: ${leadId}`);
  }

  return { research, lead: updatedLead, company: updatedCompany, runId };
}
