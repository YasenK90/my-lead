import { setTimeout as sleep } from "node:timers/promises";

import { db } from "@/lib/db";
import { ingestResults } from "@/lib/ingest/ingestResults";
import type { RemoteLogEntry } from "@/lib/scraper-client";
import { createRemoteScrapeJob, getRemoteScrapeJob } from "@/lib/scraper-client";

const POLL_INTERVAL_MS = 2_000;
const OVERALL_TIMEOUT_MS = 10 * 60_000;
const MAX_LOG_ENTRIES = 500;

type StoredLogEntry = { ts: string; level: string; msg: string };

function toStored(entries: RemoteLogEntry[]): StoredLogEntry[] {
  return entries.map((e) => ({ ts: e.ts ?? "", level: e.level, msg: e.msg }));
}

async function appendLog(scrapeJobId: string, entries: StoredLogEntry[]): Promise<void> {
  if (entries.length === 0) return;
  const row = await db.scrapeJob.findUnique({
    where: { id: scrapeJobId },
    select: { log: true },
  });
  const current = Array.isArray(row?.log) ? (row.log as StoredLogEntry[]) : [];
  const merged = [...current, ...entries].slice(-MAX_LOG_ENTRIES);
  await db.scrapeJob.update({ where: { id: scrapeJobId }, data: { log: merged } });
}

async function finish(
  scrapeJobId: string,
  status: "DONE" | "FAILED",
  extra: { error?: string; totalFound?: number; ingested?: number },
): Promise<void> {
  await db.scrapeJob.update({
    where: { id: scrapeJobId },
    data: { status, finishedAt: new Date(), ...extra },
  });
}

export async function scrapeOrchestrate(scrapeJobId: string): Promise<void> {
  const row = await db.scrapeJob.findUnique({ where: { id: scrapeJobId } });
  if (!row) {
    throw new Error(`scrape job ${scrapeJobId} not found`);
  }
  const params = (row.params ?? {}) as Record<string, unknown>;

  await db.scrapeJob.update({ where: { id: scrapeJobId }, data: { status: "RUNNING" } });
  await appendLog(scrapeJobId, [
    { ts: new Date().toISOString(), level: "info", msg: `orchestrator started for ${row.adapter}` },
  ]);

  let remoteId: string;
  try {
    remoteId = await createRemoteScrapeJob(row.adapter, params);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await appendLog(scrapeJobId, [
      { ts: new Date().toISOString(), level: "error", msg: `create remote job failed: ${message}` },
    ]);
    await finish(scrapeJobId, "FAILED", { error: message });
    throw err;
  }

  await appendLog(scrapeJobId, [
    { ts: new Date().toISOString(), level: "info", msg: `remote job ${remoteId} created` },
  ]);

  const deadline = Date.now() + OVERALL_TIMEOUT_MS;
  let mergedRemoteEntries = 0;
  while (Date.now() < deadline) {
    await sleep(POLL_INTERVAL_MS);
    let remote;
    try {
      remote = await getRemoteScrapeJob(remoteId);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await appendLog(scrapeJobId, [
        { ts: new Date().toISOString(), level: "warning", msg: `poll failed: ${message}` },
      ]);
      continue;
    }

    if (remote.log.length > mergedRemoteEntries) {
      const fresh =
        remote.log.length < mergedRemoteEntries ? remote.log : remote.log.slice(mergedRemoteEntries);
      mergedRemoteEntries = remote.log.length;
      await appendLog(scrapeJobId, toStored(fresh));
    }

    if (remote.status === "failed") {
      const message = remote.error ?? "remote scrape job failed";
      await finish(scrapeJobId, "FAILED", { error: message });
      return;
    }

    if (remote.status === "done") {
      try {
        const counts = await ingestResults(row.adapter, params, remote.results);
        await appendLog(scrapeJobId, [
          {
            ts: new Date().toISOString(),
            level: "info",
            msg: `ingested: ${counts.created} created, ${counts.attached} attached, ${counts.skipped} skipped`,
          },
        ]);
        await finish(scrapeJobId, "DONE", {
          totalFound: remote.results.length,
          ingested: counts.created + counts.attached,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        await appendLog(scrapeJobId, [
          { ts: new Date().toISOString(), level: "error", msg: `ingest failed: ${message}` },
        ]);
        await finish(scrapeJobId, "FAILED", { error: `ingest failed: ${message}` });
        throw err;
      }
      return;
    }
  }

  await appendLog(scrapeJobId, [
    { ts: new Date().toISOString(), level: "error", msg: "timed out waiting for remote job" },
  ]);
  await finish(scrapeJobId, "FAILED", { error: "timed out waiting for remote scrape job" });
}
