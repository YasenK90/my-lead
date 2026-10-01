import { z } from "zod";

export const PROVIDERS = ["openai", "anthropic", "google"] as const;
export const TASKS = ["enrich", "score", "copy", "classify"] as const;
export type TaskName = (typeof TASKS)[number];

const taskRef = z.object({
  provider: z.enum(PROVIDERS),
  model: z.string().min(1, "model is required"),
});

export const settingsSchemas = {
  "ai.providerKeys": z.object({
    openai: z.string(),
    anthropic: z.string(),
    google: z.string(),
  }),
  "ai.taskModels": z.object({
    enrich: taskRef,
    score: taskRef,
    copy: taskRef,
    classify: taskRef,
  }),
  "ai.budgetDailyUsd": z.coerce.number().min(0),
  smtp: z.object({
    host: z.string(),
    port: z.coerce.number().int().min(1).max(65535),
    user: z.string(),
    pass: z.string(),
    from: z.string(),
  }),
  imap: z.object({
    host: z.string(),
    port: z.coerce.number().int().min(1).max(65535),
    user: z.string(),
    pass: z.string(),
  }),
  sending: z.object({
    sendCapDaily: z.coerce.number().int().min(0),
    warmupDays: z.coerce.number().int().min(0),
    businessHoursStart: z.coerce.number().int().min(0).max(23),
    businessHoursEnd: z.coerce.number().int().min(1).max(24),
    minIntervalSec: z.coerce.number().int().min(1),
    maxIntervalSec: z.coerce.number().int().min(1),
  }),
  footer: z.object({
    name: z.string(),
    address: z.string(),
    unsubscribeBaseUrl: z.string(),
  }),
} as const;

export type SettingsKey = keyof typeof settingsSchemas;
export type SettingsPayload = { [K in SettingsKey]: z.infer<(typeof settingsSchemas)[K]> };

export const SECRET_PATHS: Record<string, string[]> = {
  "ai.providerKeys": ["openai", "anthropic", "google"],
  smtp: ["pass"],
  imap: ["pass"],
};

export const SETTINGS_DEFAULTS: SettingsPayload = {
  "ai.providerKeys": { openai: "", anthropic: "", google: "" },
  "ai.taskModels": {
    enrich: { provider: "anthropic", model: "claude-haiku-4-5" },
    score: { provider: "anthropic", model: "claude-haiku-4-5" },
    copy: { provider: "anthropic", model: "claude-sonnet-4-6" },
    classify: { provider: "anthropic", model: "claude-haiku-4-5" },
  },
  "ai.budgetDailyUsd": 5,
  smtp: { host: "", port: 587, user: "", pass: "", from: "" },
  imap: { host: "", port: 993, user: "", pass: "" },
  sending: {
    sendCapDaily: 20,
    warmupDays: 14,
    businessHoursStart: 9,
    businessHoursEnd: 17,
    minIntervalSec: 90,
    maxIntervalSec: 300,
  },
  footer: { name: "", address: "", unsubscribeBaseUrl: "" },
};

export const SETTING_KEYS = Object.keys(settingsSchemas) as SettingsKey[];
