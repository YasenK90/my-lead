import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";

import { db } from "@/lib/db";
import {
  ANALYTICS_QUEUES,
  getEmailStats,
  getJobOverview,
  getScrapeStats,
  getSpendByModel,
  getSpendByTask,
  type AnalyticsWindow,
} from "./analytics";

const DAY = 24 * 60 * 60 * 1000;
const uid = randomUUID().slice(0, 8);

const createdLeadIds: string[] = [];
const createdCampaignIds: string[] = [];
const createdAiRunIds: string[] = [];
const createdScrapeJobIds: string[] = [];

const window: AnalyticsWindow = { start: new Date(Date.now() - 45 * DAY), end: new Date(Date.now() - 40 * DAY) };

async function seedContactState() {
  const lead = await db.lead.create({
    data: { name: `Ana ${uid}`, stage: "DISCOVERED", email: `ana-${uid}@example.test` },
  });
  const campaign = await db.campaign.create({
    data: { name: `Ana campaign ${uid}`, subjectTemplate: "s", bodyTemplate: "b" },
  });
  createdLeadIds.push(lead.id);
  createdCampaignIds.push(campaign.id);
  return db.contactState.create({ data: { campaignId: campaign.id, leadId: lead.id, state: "QUEUED" } });
}

async function seedMessage(
  contactStateId: string,
  direction: "OUTBOUND" | "INBOUND",
  status: "SENT" | "RECEIVED" | "FAILED",
  at: Date,
) {
  return db.emailMessage.create({
    data: {
      contactStateId,
      direction,
      status,
      messageId: `<${randomUUID()}@test.local>`,
      subject: `s-${uid}`,
      body: "b",
      sentAt: direction === "OUTBOUND" && status === "SENT" ? at : null,
      receivedAt: direction === "INBOUND" ? at : null,
      createdAt: at,
    },
  });
}

async function seedAiRun(task: string, model: string, costUsd: number, createdAt: Date) {
  const run = await db.aiRun.create({
    data: { provider: "anthropic", model, task, entityType: "lead", costUsd, status: "SUCCEEDED", createdAt },
  });
  createdAiRunIds.push(run.id);
  return run;
}

async function seedScrapeJob(status: "DONE" | "FAILED" | "RUNNING" | "QUEUED", createdAt: Date) {
  const job = await db.scrapeJob.create({
    data: { adapter: `ana-${uid}`, status, createdAt },
  });
  createdScrapeJobIds.push(job.id);
  return job;
}

afterEach(async () => {
  if (createdCampaignIds.length > 0) {
    await db.campaign.deleteMany({ where: { id: { in: createdCampaignIds.splice(0) } } });
  }
  if (createdLeadIds.length > 0) {
    await db.lead.deleteMany({ where: { id: { in: createdLeadIds.splice(0) } } });
  }
  if (createdAiRunIds.length > 0) {
    await db.aiRun.deleteMany({ where: { id: { in: createdAiRunIds.splice(0) } } });
  }
  if (createdScrapeJobIds.length > 0) {
    await db.scrapeJob.deleteMany({ where: { id: { in: createdScrapeJobIds.splice(0) } } });
  }
});

describe("getEmailStats", () => {
  it("counts sends and replies in-window, buckets sends by day, and excludes out-of-window rows", async () => {
    const cs = await seedContactState();
    const inWindow = new Date(Date.now() - 42 * DAY);
    await seedMessage(cs.id, "OUTBOUND", "SENT", inWindow);
    await seedMessage(cs.id, "OUTBOUND", "SENT", inWindow);
    await seedMessage(cs.id, "INBOUND", "RECEIVED", new Date(Date.now() - 41 * DAY));
    await seedMessage(cs.id, "OUTBOUND", "FAILED", new Date(Date.now() - 42 * DAY));
    await seedMessage(cs.id, "OUTBOUND", "SENT", new Date(Date.now() - 46 * DAY));
    await seedMessage(cs.id, "OUTBOUND", "SENT", new Date(Date.now() - 38 * DAY));

    const stats = await getEmailStats(window);

    expect(stats.sends).toBe(2);
    expect(stats.replies).toBe(1);
    expect(stats.replyRate).toBeCloseTo(0.5);
    expect(stats.sendsByDay).toHaveLength(6);
    expect(stats.sendsByDay.reduce((s, d) => s + d.count, 0)).toBe(2);
    const seedDay = stats.sendsByDay.find((d) => d.count > 0);
    expect(seedDay?.count).toBe(2);
    expect(stats.sendsByDay.every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.date))).toBe(true);
  });

  it("returns zeroed stats for an empty window instead of NaN", async () => {
    const stats = await getEmailStats({ start: new Date(Date.now() - 45 * DAY), end: new Date(Date.now() - 44 * DAY) });
    expect(stats.sends).toBe(0);
    expect(stats.replies).toBe(0);
    expect(stats.replyRate).toBe(0);
    expect(stats.sendsByDay.every((d) => d.count === 0)).toBe(true);
    expect(stats.sendsByDay).toHaveLength(2);
  });
});

describe("spend aggregates", () => {
  it("sums cost by task and by model, sorted by spend, excluding out-of-window runs", async () => {
    const inWindow = new Date(Date.now() - 42 * DAY);
    await seedAiRun("enrich", "claude-haiku", 0.0123, inWindow);
    await seedAiRun("enrich", "claude-haiku", 0.0123, inWindow);
    await seedAiRun("score", "gpt-5-mini", 0.004, inWindow);
    await seedAiRun("copy", "gemini-flash", 99.99, new Date(Date.now() - 50 * DAY));

    const byTask = await getSpendByTask(window);
    const byModel = await getSpendByModel(window);

    expect(byTask).toEqual([
      { key: "enrich", runs: 2, costUsd: 0.0246 },
      { key: "score", runs: 1, costUsd: 0.004 },
    ]);
    expect(byModel).toEqual([
      { key: "claude-haiku", runs: 2, costUsd: 0.0246 },
      { key: "gpt-5-mini", runs: 1, costUsd: 0.004 },
    ]);
  });
});

describe("getScrapeStats", () => {
  it("computes success rate over settled jobs only and keeps queued/running visible", async () => {
    const inWindow = new Date(Date.now() - 42 * DAY);
    await seedScrapeJob("DONE", inWindow);
    await seedScrapeJob("DONE", inWindow);
    await seedScrapeJob("DONE", inWindow);
    await seedScrapeJob("FAILED", inWindow);
    await seedScrapeJob("RUNNING", inWindow);
    await seedScrapeJob("QUEUED", inWindow);
    await seedScrapeJob("DONE", new Date(Date.now() - 50 * DAY));

    const stats = await getScrapeStats(window);

    expect(stats).toEqual({
      total: 6,
      done: 3,
      failed: 1,
      queued: 1,
      running: 1,
      successRate: 0.75,
    });
  });

  it("reports 0 success rate when nothing settled yet", async () => {
    const stats = await getScrapeStats({ start: new Date(Date.now() - 45 * DAY), end: new Date(Date.now() - 44 * DAY) });
    expect(stats.successRate).toBe(0);
    expect(stats.total).toBe(0);
  });
});

describe("getJobOverview", () => {
  it("returns counts for every queue and a shaped failed-job list", async () => {
    const overview = await getJobOverview();

    expect(overview.queues.map((q) => q.queue)).toEqual([...ANALYTICS_QUEUES]);
    for (const q of overview.queues) {
      expect(q.waiting).toBeGreaterThanOrEqual(0);
      expect(q.active).toBeGreaterThanOrEqual(0);
      expect(q.failed).toBeGreaterThanOrEqual(0);
      expect(q.completed).toBeGreaterThanOrEqual(0);
    }
    expect(Array.isArray(overview.failed)).toBe(true);
    for (const job of overview.failed) {
      expect(ANALYTICS_QUEUES).toContain(job.queue as (typeof ANALYTICS_QUEUES)[number]);
      expect(job.reason).toBeTruthy();
      expect(typeof job.attempts).toBe("number");
    }
  });
});
