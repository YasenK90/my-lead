import { describe, expect, it } from "vitest";
import { estimateCostUsd, pricePer1K } from "./pricing";

describe("per-1K pricing table", () => {
  it("computes cost as tokens/1000 * per-1K rate", () => {
    expect(estimateCostUsd("anthropic", "claude-haiku-4-5", 1000, 1000)).toBeCloseTo(
      0.001 + 0.005,
      6,
    );
    expect(estimateCostUsd("anthropic", "claude-haiku-4-5", 100, 50)).toBeCloseTo(
      0.0001 + 0.00025,
      6,
    );
  });

  it("rounds to the 6-decimal precision of the costUsd column", () => {
    const cost = estimateCostUsd("openai", "gpt-5-nano", 123, 456);
    expect(cost).toBe(Math.round(cost * 1e6) / 1e6);
  });

  it("matches dated model ids to their base model price", () => {
    expect(pricePer1K("anthropic", "claude-haiku-4-5-20251001")).toEqual({
      in: 0.001,
      out: 0.005,
    });
  });

  it("does not cross provider boundaries when matching prefixes", () => {
    expect(pricePer1K("google", "claude-haiku-4-5")).toBeNull();
    expect(estimateCostUsd("openai", "mystery-model", 1000, 1000)).toBe(0);
  });
});
