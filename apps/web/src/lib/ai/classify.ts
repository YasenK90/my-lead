import type { ProviderName } from "@/lib/ai/pricing";
import type { Provider } from "@/lib/ai/providers";
import { runJson } from "@/lib/ai/run";
import { ClassifyOutputSchema, REPLY_LABELS } from "@/lib/ai/schemas";
import { loadSettings } from "@/lib/settings";

const CLASSIFY_MAX_TOKENS = 500;

const SYSTEM_PROMPT = [
  "You classify inbound replies to outbound B2B outreach emails.",
  "Labels:",
  '- "interested": the sender wants to talk, asks for a call/demo/pricing, or is open to next steps.',
  '- "not_interested": the sender declines, says no thanks, or asks to be left alone.',
  '- "auto_reply": out-of-office, vacation, receipt, or any machine-generated response.',
  '- "other": anything that does not fit the above, including ambiguous or spammy messages.',
  'Respond with JSON only: {"label": "interested|not_interested|auto_reply|other", "reason": string}.',
].join(" ");

export type ReplyLabel = (typeof REPLY_LABELS)[number];

export type ClassifyOptions = {
  provider?: ProviderName;
  model?: string;
  providerImpl?: Provider;
};

export async function classifyReply(
  input: {
    subject: string;
    body: string;
    sender: string;
    entityType?: string;
    entityId?: string;
  },
  opts: ClassifyOptions = {},
): Promise<ReplyLabel> {
  const settings = await loadSettings();
  const taskRef = settings["ai.taskModels"].classify;
  const provider = opts.provider ?? taskRef.provider;
  const model = opts.model ?? taskRef.model;

  const prompt = [
    `From: ${input.sender}`,
    `Subject: ${input.subject}`,
    "",
    "Body:",
    input.body.slice(0, 4000),
  ].join("\n");

  const { data } = await runJson(ClassifyOutputSchema, {
    task: "classify",
    entityType: input.entityType ?? "EmailMessage",
    entityId: input.entityId,
    provider,
    model,
    system: SYSTEM_PROMPT,
    prompt,
    maxTokens: CLASSIFY_MAX_TOKENS,
    providerImpl: opts.providerImpl,
  });

  return data.label;
}
