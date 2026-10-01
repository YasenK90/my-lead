import { describe, expect, it } from "vitest";

import { SETTINGS_DEFAULTS } from "@/lib/settings-schema";
import {
  canSendNow,
  campaignAgeDay,
  effectiveDailyCap,
  jitteredDelayMs,
  withinBusinessHours,
} from "./throttle";

const sending = { ...SETTINGS_DEFAULTS.sending };
const DAY = 86_400_000;

describe("withinBusinessHours (UTC)", () => {
  it("opens at the start hour and closes at the end hour", () => {
    expect(withinBusinessHours(new Date("2026-06-15T09:00:00Z"), 9, 17)).toBe(true);
    expect(withinBusinessHours(new Date("2026-06-15T16:59:00Z"), 9, 17)).toBe(true);
    expect(withinBusinessHours(new Date("2026-06-15T08:59:00Z"), 9, 17)).toBe(false);
    expect(withinBusinessHours(new Date("2026-06-15T17:00:00Z"), 9, 17)).toBe(false);
  });

  it("handles overnight windows and zero-width windows", () => {
    expect(withinBusinessHours(new Date("2026-06-15T23:00:00Z"), 22, 6)).toBe(true);
    expect(withinBusinessHours(new Date("2026-06-15T05:59:00Z"), 22, 6)).toBe(true);
    expect(withinBusinessHours(new Date("2026-06-15T12:00:00Z"), 22, 6)).toBe(false);
    expect(withinBusinessHours(new Date("2026-06-15T12:00:00Z"), 12, 12)).toBe(false);
  });
});

describe("campaignAgeDay", () => {
  it("is day 1 within the first 24h and increments daily", () => {
    const created = new Date("2026-06-01T10:00:00Z");
    expect(campaignAgeDay(created, new Date("2026-06-01T23:59:00Z"))).toBe(1);
    expect(campaignAgeDay(created, new Date("2026-06-02T09:59:00Z"))).toBe(1);
    expect(campaignAgeDay(created, new Date("2026-06-02T10:00:00Z"))).toBe(2);
    expect(campaignAgeDay(created, new Date("2026-06-11T10:00:00Z"))).toBe(11);
  });
});

describe("effectiveDailyCap", () => {
  const created = new Date("2026-06-01T00:00:00Z");

  it("returns the raw campaign cap when warmup is disabled", () => {
    expect(
      effectiveDailyCap({ sendCapDaily: 20, warmup: null, createdAt: created }, { ...sending, warmupDays: 0 }, created),
    ).toBe(20);
  });

  it("ramps linearly over settings.warmupDays and reaches the cap on the final ramp day", () => {
    const s = { ...sending, warmupDays: 5 };
    const cap = (day: number) =>
      effectiveDailyCap(
        { sendCapDaily: 20, warmup: null, createdAt: created },
        s,
        new Date(created.getTime() + (day - 1) * DAY + 3_600_000),
      );
    expect(cap(1)).toBe(4);
    expect(cap(3)).toBe(12);
    expect(cap(5)).toBe(20);
    expect(cap(99)).toBe(20);
  });

  it("prefers the campaign cumulative day array and clamps to the campaign cap", () => {
    const warmup = { days: [5, 10, 20] };
    const capFor = (base: number, day: number) =>
      effectiveDailyCap(
        { sendCapDaily: base, warmup, createdAt: created },
        sending,
        new Date(created.getTime() + (day - 1) * DAY),
      );
    expect(capFor(50, 1)).toBe(5);
    expect(capFor(50, 2)).toBe(10);
    expect(capFor(50, 3)).toBe(20);
    expect(capFor(50, 40)).toBe(20);
    expect(capFor(7, 3)).toBe(7);
  });

  it("ignores malformed warmup JSON", () => {
    expect(
      effectiveDailyCap(
        { sendCapDaily: 12, warmup: { days: ["x"] }, createdAt: created },
        { ...sending, warmupDays: 0 },
        created,
      ),
    ).toBe(12);
    expect(
      effectiveDailyCap(
        { sendCapDaily: 12, warmup: "nonsense", createdAt: created },
        { ...sending, warmupDays: 0 },
        created,
      ),
    ).toBe(12);
  });
});

describe("canSendNow", () => {
  it("allows until the cap is reached and blocks at the boundary", () => {
    expect(canSendNow(0, 3)).toBe(true);
    expect(canSendNow(2, 3)).toBe(true);
    expect(canSendNow(3, 3)).toBe(false);
    expect(canSendNow(4, 3)).toBe(false);
  });
});

describe("jitteredDelayMs", () => {
  const bounds = { ...sending, minIntervalSec: 90, maxIntervalSec: 300 };

  it("maps rand 0/1 to the exact interval bounds", () => {
    expect(jitteredDelayMs(bounds, () => 0)).toBe(90_000);
    expect(jitteredDelayMs(bounds, () => 1)).toBe(300_000);
    expect(jitteredDelayMs(bounds, () => 0.5)).toBe(195_000);
  });

  it("clamps out-of-range randomness so bounds always hold", () => {
    expect(jitteredDelayMs(bounds, () => 2)).toBe(300_000);
    expect(jitteredDelayMs(bounds, () => -1)).toBe(90_000);
  });

  it("works when min equals max", () => {
    expect(jitteredDelayMs({ ...bounds, minIntervalSec: 120, maxIntervalSec: 120 }, () => 0.42)).toBe(120_000);
  });
});
