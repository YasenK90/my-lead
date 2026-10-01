import { z } from "zod";

export const CAMPAIGN_STATUSES = ["DRAFT", "ACTIVE", "PAUSED", "COMPLETED"] as const;

const name = z.string().trim().min(1, "name is required").max(120);
const targetQuery = z.string().trim().max(300);
const rubric = z.string().max(4000);
const tone = z.string().trim().min(1, "tone is required").max(60);
const subjectTemplate = z.string().trim().min(1, "subject template is required").max(300);
const bodyTemplate = z.string().min(1, "body template is required").max(10000);
const sendCapDaily = z.coerce.number().int().min(0).max(1000);
const warmup = z.record(z.string(), z.unknown());
const status = z.enum(CAMPAIGN_STATUSES);

export const campaignCreateSchema = z.object({
  name,
  targetQuery: targetQuery.optional(),
  rubric: rubric.optional(),
  tone: tone.optional(),
  subjectTemplate,
  bodyTemplate,
  sendCapDaily: sendCapDaily.optional(),
  warmup: warmup.nullable().optional(),
  status: status.optional(),
});

export const campaignUpdateSchema = campaignCreateSchema.partial();

export type CampaignCreateInput = z.infer<typeof campaignCreateSchema>;
