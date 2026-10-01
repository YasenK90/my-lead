import { estimateCostUsd, type ProviderName } from "@/lib/ai/pricing";
import { getProvider, type Provider } from "@/lib/ai/providers";
import { db } from "@/lib/db";
import { loadSettings, type SettingsPayload } from "@/lib/settings";
import type { ZodType } from "zod";

export class BudgetExceededError extends Error {
  constructor(
    public readonly spentUsd: number,
    public readonly budgetUsd: number,
  ) {
    super(
      `Daily AI budget exceeded: spent $${spentUsd.toFixed(4)} of $${budgetUsd.toFixed(4)} today`,
    );
    this.name = "BudgetExceededError";
  }
}

export class InvalidAiOutputError extends Error {
  constructor(
    public readonly attempts: number,
    cause: unknown,
  ) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    super(`AI returned invalid structured output after ${attempts} attempt(s): ${reason}`);
    this.name = "InvalidAiOutputError";
    this.cause = cause;
  }
}

export async function assertWithinDailyBudget(
  settings?: SettingsPayload,
): Promise<void> {
  const resolved = settings ?? (await loadSettings());
  const budget = resolved["ai.budgetDailyUsd"];
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const agg = await db.aiRun.aggregate({
    where: { createdAt: { gte: startOfDay } },
    _sum: { costUsd: true },
  });
  const spent = Number(agg._sum.costUsd ?? 0);
  if (spent >= budget) {
    throw new BudgetExceededError(spent, budget);
  }
}

export type TrackCallOptions = {
  task: string;
  entityType: string;
  entityId?: string;
  provider: ProviderName;
  model: string;
  prompt: string;
  system?: string;
  maxTokens: number;
  providerImpl?: Provider;
};

export type TrackedCall = {
  runId: string;
  text: string;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  latencyMs: number;
};

export async function withCostTracking(opts: TrackCallOptions): Promise<TrackedCall> {
  const settings = await loadSettings();
  await assertWithinDailyBudget(settings);

  const run = await db.aiRun.create({
    data: {
      provider: opts.provider,
      model: opts.model,
      task: opts.task,
      entityType: opts.entityType,
      entityId: opts.entityId,
      status: "RUNNING",
    },
  });

  const provider = opts.providerImpl ?? getProvider(opts.provider);
  const startedAt = Date.now();
  try {
    const result = await provider.chat({
      apiKey: settings["ai.providerKeys"][opts.provider],
      model: opts.model,
      prompt: opts.prompt,
      system: opts.system,
      maxTokens: opts.maxTokens,
    });
    const latencyMs = Date.now() - startedAt;
    const costUsd = estimateCostUsd(
      opts.provider,
      opts.model,
      result.tokensIn,
      result.tokensOut,
    );
    await db.aiRun.update({
      where: { id: run.id },
      data: {
        tokensIn: result.tokensIn,
        tokensOut: result.tokensOut,
        costUsd,
        latencyMs,
        status: "SUCCEEDED",
        finishedAt: new Date(),
      },
    });
    return {
      runId: run.id,
      text: result.text,
      tokensIn: result.tokensIn,
      tokensOut: result.tokensOut,
      costUsd,
      latencyMs,
    };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const message = err instanceof Error ? err.message : String(err);
    await db.aiRun.update({
      where: { id: run.id },
      data: { latencyMs, status: "FAILED", error: message, finishedAt: new Date() },
    });
    throw err;
  }
}

function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : text;
  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  const jsonText =
    firstBrace >= 0 && lastBrace > firstBrace
      ? candidate.slice(firstBrace, lastBrace + 1)
      : candidate;
  return JSON.parse(jsonText);
}

export type JsonCallResult<T> = { data: T; runId: string };

const MAX_JSON_ATTEMPTS = 2;

export async function runJson<T>(
  schema: ZodType<T>,
  opts: TrackCallOptions,
): Promise<JsonCallResult<T>> {
  let previousText: string | null = null;
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= MAX_JSON_ATTEMPTS; attempt++) {
    const prompt = previousText
      ? `${opts.prompt}\n\nYour previous response was invalid:\n${previousText}\nReason: ${String(
          lastError,
        )}\nRespond again with JSON only.`
      : opts.prompt;
    const call = await withCostTracking({ ...opts, prompt });
    previousText = call.text;
    try {
      const parsed = schema.parse(extractJson(call.text));
      return { data: parsed, runId: call.runId };
    } catch (err) {
      lastError = err;
      await db.aiRun.update({
        where: { id: call.runId },
        data: {
          status: "FAILED",
          error: `invalid structured output: ${err instanceof Error ? err.message : String(err)}`,
        },
      });
    }
  }

  throw new InvalidAiOutputError(MAX_JSON_ATTEMPTS, lastError);
}
