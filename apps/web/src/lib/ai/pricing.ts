export type ProviderName = "openai" | "anthropic" | "google";

type Price = { in: number; out: number };

// USD per 1K tokens: {in: input price, out: output price}.
const PRICING: Record<string, Price> = {
  "anthropic:claude-haiku-4-5": { in: 0.001, out: 0.005 },
  "anthropic:claude-sonnet-4-6": { in: 0.003, out: 0.015 },
  "anthropic:claude-opus-4-6": { in: 0.015, out: 0.075 },
  "openai:gpt-5-nano": { in: 0.00005, out: 0.0004 },
  "openai:gpt-5-mini": { in: 0.00025, out: 0.002 },
  "openai:gpt-5": { in: 0.00125, out: 0.01 },
  "openai:gpt-4o-mini": { in: 0.00015, out: 0.0006 },
  "openai:gpt-4o": { in: 0.0025, out: 0.01 },
  "google:gemini-2.5-flash": { in: 0.0003, out: 0.0025 },
  "google:gemini-2.5-pro": { in: 0.00125, out: 0.01 },
  "google:gemini-2.0-flash": { in: 0.0001, out: 0.0004 },
};

/** Per-1K USD price, exact match first, then base-model match for dated ids (claude-haiku-4-5-20251001). */
export function pricePer1K(provider: ProviderName, model: string): Price | null {
  const exact = PRICING[`${provider}:${model}`];
  if (exact) return exact;
  const prefix = `${provider}:`;
  for (const [key, price] of Object.entries(PRICING)) {
    if (key.startsWith(prefix) && model.startsWith(key.slice(prefix.length))) {
      return price;
    }
  }
  return null;
}

export function estimateCostUsd(
  provider: ProviderName,
  model: string,
  tokensIn: number,
  tokensOut: number,
): number {
  const price = pricePer1K(provider, model);
  if (!price) {
    // Unlisted model: record 0 instead of guessing a price; the budget cap still
    // counts every priced run.
    return 0;
  }
  const usd = (tokensIn / 1000) * price.in + (tokensOut / 1000) * price.out;
  return Math.round(usd * 1e6) / 1e6;
}
