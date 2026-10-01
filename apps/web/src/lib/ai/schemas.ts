import { z } from "zod";

export const EnrichOutputSchema = z.object({
  company: z.object({
    name: z.string().optional(),
    industry: z.string().optional(),
    sizeBand: z.string().optional(),
    location: z.string().optional(),
    description: z.string().optional(),
    website: z.string().url().optional(),
  }),
  contact: z.object({
    name: z.string().optional(),
    title: z.string().optional(),
    email: z.string().email().optional(),
  }),
  notes: z.string().min(1),
  citations: z
    .array(
      z.object({
        claim: z.string().min(1),
        sourceUrl: z.string().url(),
      }),
    )
    .min(1),
});

export type EnrichOutput = z.infer<typeof EnrichOutputSchema>;

export const ScoreOutputSchema = z.object({
  score: z.number().int().min(0).max(100),
  rationale: z.string().min(1),
  tags: z.array(z.string().min(1)),
  disqualifiers: z.array(z.string().min(1)),
});

export type ScoreOutput = z.infer<typeof ScoreOutputSchema>;

export const CopyOutputSchema = z.object({
  subject: z.string().min(3).max(200),
  body: z.string().min(10).max(8000),
});

export type CopyOutput = z.infer<typeof CopyOutputSchema>;

export const REPLY_LABELS = ["interested", "not_interested", "auto_reply", "other"] as const;

export const ClassifyOutputSchema = z.object({
  label: z.enum(REPLY_LABELS),
  reason: z.string().min(1).max(500),
});

export type ClassifyOutput = z.infer<typeof ClassifyOutputSchema>;
