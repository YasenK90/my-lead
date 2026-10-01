import {
  COPY_QUEUE,
  ENRICH_QUEUE,
  SCORE_QUEUE,
  SCRAPE_ORCHESTRATE_QUEUE,
  SEND_QUEUE,
  getQueue,
} from "@/lib/queue";
import { db } from "@/lib/db";

export type AnalyticsWindow = { start: Date; end?: Date };

export type EmailStats = {
  sends: number;
  replies: number;
  replyRate: number;
  sendsByDay: { date: string; count: number }[];
};

export type SpendRow = { key: string; runs: number; costUsd: number };

export type ScrapeStats = {
  total: number;
  done: number;
  failed: number;
  queued: number;
  running: number;
  successRate: number;
};

export type JobQueueStats = {
  queue: string;
  waiting: number;
  active: number;
  failed: number;
  completed: number;
};

export type FailedJob = {
  queue: string;
  id: string;
  name: string;
  reason: string;
  at: string | null;
  attempts: number;
};

export type JobOverview = { queues: JobQueueStats[]; failed: FailedJob[] };

function dayKey(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

function floorDay(d: Date): Date {
  const f = new Date(d);
  f.setHours(0, 0, 0, 0);
  return f;
}

function createdAtWindow(w: AnalyticsWindow) {
  return { gte: w.start, ...(w.end ? { lte: w.end } : {}) };
}

/** One query serves both the sends/day chart and the reply-rate stat. */
export async function getEmailStats(w: AnalyticsWindow): Promise<EmailStats> {
  const sentWindow = { gte: w.start, ...(w.end ? { lte: w.end } : {}) };
  const rows = await db.emailMessage.findMany({
    where: {
      OR: [
        { direction: "OUTBOUND", status: "SENT", sentAt: sentWindow },
        { direction: "INBOUND", status: "RECEIVED", receivedAt: sentWindow },
      ],
    },
    select: { direction: true, sentAt: true, receivedAt: true },
  });

  let sends = 0;
  let replies = 0;
  const byDate = new Map<string, number>();
  for (const row of rows) {
    if (row.direction === "OUTBOUND") {
      sends += 1;
      if (row.sentAt) byDate.set(dayKey(row.sentAt), (byDate.get(dayKey(row.sentAt)) ?? 0) + 1);
    } else {
      replies += 1;
    }
  }

  const first = floorDay(w.start);
  const last = floorDay(w.end ?? new Date());
  const sendsByDay: { date: string; count: number }[] = [];
  for (let cursor = new Date(first); cursor <= last; cursor.setDate(cursor.getDate() + 1)) {
    const key = dayKey(cursor);
    sendsByDay.push({ date: key, count: byDate.get(key) ?? 0 });
  }

  return { sends, replies, replyRate: sends > 0 ? replies / sends : 0, sendsByDay };
}

export async function getSpendByTask(w: AnalyticsWindow): Promise<SpendRow[]> {
  const rows = await db.aiRun.groupBy({
    by: ["task"],
    where: { createdAt: createdAtWindow(w) },
    _count: { _all: true },
    _sum: { costUsd: true },
  });
  return rows
    .map((r) => ({ key: r.task, runs: r._count._all, costUsd: Number(r._sum.costUsd ?? 0) }))
    .sort((a, b) => b.costUsd - a.costUsd);
}

export async function getSpendByModel(w: AnalyticsWindow): Promise<SpendRow[]> {
  const rows = await db.aiRun.groupBy({
    by: ["model"],
    where: { createdAt: createdAtWindow(w) },
    _count: { _all: true },
    _sum: { costUsd: true },
  });
  return rows
    .map((r) => ({ key: r.model, runs: r._count._all, costUsd: Number(r._sum.costUsd ?? 0) }))
    .sort((a, b) => b.costUsd - a.costUsd);
}

export async function getScrapeStats(w: AnalyticsWindow): Promise<ScrapeStats> {
  const rows = await db.scrapeJob.groupBy({
    by: ["status"],
    where: { createdAt: createdAtWindow(w) },
    _count: { _all: true },
  });
  const counts = new Map(rows.map((r) => [r.status, r._count._all]));
  const done = counts.get("DONE") ?? 0;
  const failed = counts.get("FAILED") ?? 0;
  const settled = done + failed;
  return {
    total: rows.reduce((sum, r) => sum + r._count._all, 0),
    done,
    failed,
    queued: counts.get("QUEUED") ?? 0,
    running: counts.get("RUNNING") ?? 0,
    successRate: settled > 0 ? done / settled : 0,
  };
}

export const ANALYTICS_QUEUES = [
  SCRAPE_ORCHESTRATE_QUEUE,
  ENRICH_QUEUE,
  SCORE_QUEUE,
  COPY_QUEUE,
  SEND_QUEUE,
] as const;

export async function getJobOverview(): Promise<JobOverview> {
  const queues = ANALYTICS_QUEUES.map((name) => getQueue(name));
  try {
    const stats = await Promise.all(
      queues.map(async (q, i) => {
        const counts = (await q.getJobCounts("waiting", "active", "failed", "completed")) as Record<
          string,
          number
        >;
        return {
          queue: ANALYTICS_QUEUES[i],
          waiting: counts.waiting ?? 0,
          active: counts.active ?? 0,
          failed: counts.failed ?? 0,
          completed: counts.completed ?? 0,
        };
      }),
    );
    const failedLists = await Promise.all(
      queues.map(async (q, i) => {
        const jobs = await q.getJobs(["failed"], 0, 9);
        return jobs.map((job) => ({
          queue: ANALYTICS_QUEUES[i],
          id: job.id ?? "?",
          name: job.name,
          reason: job.failedReason ?? "unknown error",
          at: job.finishedOn ? new Date(job.finishedOn).toISOString() : null,
          attempts: job.attemptsMade,
        }));
      }),
    );
    const failed = failedLists
      .flat()
      .sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""))
      .slice(0, 20);
    return { queues: stats, failed };
  } finally {
    await Promise.all(queues.map((q) => q.close()));
  }
}
