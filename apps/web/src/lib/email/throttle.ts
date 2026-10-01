import type { SettingsPayload } from "@/lib/settings-schema";

export type SendingSettings = SettingsPayload["sending"];

export type CampaignThrottle = {
  sendCapDaily: number;
  warmup: unknown;
  createdAt: Date;
};

/**
 * Warmup JSON is free-form (typed as Prisma Json), so the optional cumulative
 * cap array is validated structurally before use: {"days": [5, 10, 20]} means
 * day 1 capped at 5, day 2 at 10, day 3+ at 20.
 */
function warmupDayCaps(warmup: unknown): number[] | null {
  if (typeof warmup !== "object" || warmup === null) return null;
  const days = (warmup as { days?: unknown }).days;
  if (!Array.isArray(days) || days.length === 0) return null;
  if (!days.every((d) => typeof d === "number" && Number.isFinite(d) && d >= 0)) {
    return null;
  }
  return days as number[];
}

/** Business hours use UTC so throttle decisions are timezone-independent and
 * deterministic in tests (no per-user timezone exists in settings). */
export function withinBusinessHours(now: Date, startHour: number, endHour: number): boolean {
  const hour = now.getUTCHours();
  if (startHour === endHour) return false;
  if (startHour < endHour) return hour >= startHour && hour < endHour;
  return hour >= startHour || hour < endHour;
}

export function campaignAgeDay(createdAt: Date, now: Date): number {
  const elapsedMs = now.getTime() - createdAt.getTime();
  return Math.max(1, Math.floor(elapsedMs / 86_400_000) + 1);
}

/** Daily send cap after the warmup ramp: campaign.cumulative day array wins,
 * else linear ramp over settings.warmupDays, else the raw campaign cap. */
export function effectiveDailyCap(
  campaign: CampaignThrottle,
  sending: SendingSettings,
  now: Date,
): number {
  const base = Math.max(0, Math.floor(campaign.sendCapDaily));
  const day = campaignAgeDay(campaign.createdAt, now);

  const caps = warmupDayCaps(campaign.warmup);
  if (caps) {
    const dayCap = caps[Math.min(day, caps.length) - 1];
    return Math.min(base, Math.max(0, Math.floor(dayCap)));
  }

  const rampDays = Math.max(0, Math.floor(sending.warmupDays));
  if (rampDays === 0) return base;
  const progress = Math.min(day, rampDays);
  return Math.min(base, Math.ceil((base * progress) / rampDays));
}

export function canSendNow(sentToday: number, cap: number): boolean {
  return sentToday < cap;
}

/** Next-attempt pacing delay, uniform in [minIntervalSec, maxIntervalSec];
 * rand() outside [0,1] is clamped so bounds hold for any source. */
export function jitteredDelayMs(
  sending: SendingSettings,
  rand: () => number = Math.random,
): number {
  const low = Math.min(sending.minIntervalSec, sending.maxIntervalSec) * 1000;
  const high = Math.max(sending.minIntervalSec, sending.maxIntervalSec) * 1000;
  const r = Math.min(1, Math.max(0, rand()));
  return Math.round(low + r * (high - low));
}
