import "dotenv/config";

import { setTimeout as sleep } from "node:timers/promises";
import { Queue, Worker } from "bullmq";

import { copyLead } from "../lib/ai/copy";
import { enrichLead } from "../lib/ai/enrich";
import { scoreLead } from "../lib/ai/score";
import { sendContactState } from "../lib/email/send";
import { pollReplies } from "../lib/email/replies";
import { db } from "../lib/db";
import { scrapeOrchestrate } from "../lib/jobs/scrapeOrchestrate";
import {
  COPY_QUEUE,
  ENRICH_QUEUE,
  SCRAPE_ORCHESTRATE_QUEUE,
  SCORE_QUEUE,
  SEND_QUEUE,
  getQueue,
  redisOptions,
} from "../lib/queue";

function requireString(data: Record<string, unknown>, key: string): string {
  const value = String(data[key] ?? "");
  if (!value) throw new Error(`job payload missing ${key}`);
  return value;
}

async function main() {
  const probe = new Queue("worker-probe", { connection: redisOptions() });
  await probe.waitUntilReady();
  console.log(`[worker] connected to ${process.env.REDIS_URL ?? "redis://localhost:6379"}`);
  await probe.close();

  const consumers: Worker[] = [];
  function addConsumer(
    name: string,
    handler: (data: Record<string, unknown>) => Promise<void>,
    concurrency = 1,
  ): void {
    const worker = new Worker(
      name,
      async (job) => {
        console.log(`[worker] ${name} ${job.id} started`);
        await handler((job.data ?? {}) as Record<string, unknown>);
        console.log(`[worker] ${name} ${job.id} done`);
      },
      { connection: redisOptions(), concurrency },
    );
    worker.on("failed", (job, err) => {
      console.error(`[worker] ${name} ${job?.id ?? "?"} failed:`, err);
    });
    consumers.push(worker);
  }

  addConsumer(
    SCRAPE_ORCHESTRATE_QUEUE,
    async (data) => {
      await scrapeOrchestrate(requireString(data, "scrapeJobId"));
    },
    2,
  );
  addConsumer(ENRICH_QUEUE, async (data) => {
    await enrichLead(requireString(data, "leadId"));
  });
  addConsumer(SCORE_QUEUE, async (data) => {
    await scoreLead(requireString(data, "leadId"));
  });
  addConsumer(COPY_QUEUE, async (data) => {
    await copyLead(requireString(data, "leadId"), requireString(data, "campaignId"));
  });
  addConsumer(SEND_QUEUE, async (data) => {
    const result = await sendContactState(requireString(data, "contactStateId"));
    if (result.error) throw new Error(result.error);
    if (!result.sent) {
      console.log(`[worker] send skipped (${result.reason}) for ${data.contactStateId}`);
    }
  });

  await Promise.all(consumers.map((w) => w.waitUntilReady()));
  console.log(
    `[worker] consumers registered: ${SCRAPE_ORCHESTRATE_QUEUE}, ${ENRICH_QUEUE}, ${SCORE_QUEUE}, ${COPY_QUEUE}, ${SEND_QUEUE}`,
  );

  const orchestrateQueue = getQueue(SCRAPE_ORCHESTRATE_QUEUE);
  const sendQueue = getQueue(SEND_QUEUE);

  let shuttingDown = false;

  // Drain loop: re-enqueues due APPROVED contact states once a minute. BullMQ
  // drops adds whose jobId exists in any state, so completed/failed leftovers
  // must be removed before re-adding (same trap as the enrich/score queues).
  const drainDueSends = async (): Promise<void> => {
    if (shuttingDown) return;
    try {
      const due = await db.contactState.findMany({
        where: {
          state: "APPROVED",
          scheduledAt: { lte: new Date() },
          campaign: { status: "ACTIVE" },
        },
        select: { id: true },
        take: 25,
      });
      for (const row of due) {
        const jobId = `send-${row.id}`;
        const existing = await sendQueue.getJob(jobId);
        if (existing) {
          const state = await existing.getState();
          if (state === "failed" || state === "completed") await existing.remove();
        }
        await sendQueue.add(
          jobId,
          { contactStateId: row.id },
          {
            jobId,
            removeOnFail: 100,
            attempts: 3,
            backoff: { type: "exponential", delay: 5_000 },
          },
        );
      }
      if (due.length > 0) console.log(`[worker] send drain enqueued ${due.length}`);
    } catch (err) {
      console.error("[worker] send drain error", err);
    }
  };

  await drainDueSends();
  const drainTimer = setInterval(() => {
    void drainDueSends();
  }, 60_000);

  const pollRepliesOnce = async (): Promise<void> => {
    if (shuttingDown) return;
    try {
      const result = await pollReplies();
      if (result.fetched > 0) {
        console.log(
          `[worker] reply poll: fetched=${result.fetched} matched=${result.matched} ignored=${result.ignored} duplicates=${result.duplicates} classified=${result.classified}`,
        );
      }
    } catch (err) {
      console.error("[worker] reply poll error", err);
    }
  };
  await pollRepliesOnce();
  const replyTimer = setInterval(() => {
    void pollRepliesOnce();
  }, 60_000);

  process.on("SIGINT", () => {
    shuttingDown = true;
  });
  process.on("SIGTERM", () => {
    shuttingDown = true;
  });

  while (!shuttingDown) {
    await sleep(5_000);
  }
  console.log("[worker] shutting down");
  clearInterval(drainTimer);
  clearInterval(replyTimer);
  await Promise.all(consumers.map((w) => w.close()));
  await orchestrateQueue.close();
  await sendQueue.close();
  console.log("[worker] shut down cleanly");
}

main().catch((err) => {
  console.error("[worker] fatal", err);
  process.exit(1);
});
