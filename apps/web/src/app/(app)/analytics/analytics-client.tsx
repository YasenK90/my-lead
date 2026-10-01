"use client";

import { useEffect, useState } from "react";

type EmailStats = {
  sends: number;
  replies: number;
  replyRate: number;
  sendsByDay: { date: string; count: number }[];
};

type SpendRow = { key: string; runs: number; costUsd: number };

type ScrapeStats = {
  total: number;
  done: number;
  failed: number;
  queued: number;
  running: number;
  successRate: number;
};

type JobQueueStats = {
  queue: string;
  waiting: number;
  active: number;
  failed: number;
  completed: number;
};

type FailedJob = {
  queue: string;
  id: string;
  name: string;
  reason: string;
  at: string | null;
  attempts: number;
};

type AnalyticsPayload = {
  windowDays: number;
  email: EmailStats;
  spendByTask: SpendRow[];
  spendByModel: SpendRow[];
  scrape: ScrapeStats;
  jobs: { queues: JobQueueStats[]; failed: FailedJob[] };
};

function pct(n: number): string {
  return `${Math.round(n * 100)}%`;
}

function usd(n: number): string {
  return `$${n.toFixed(4)}`;
}

function StatCard({
  testid,
  label,
  value,
  detail,
}: {
  testid: string;
  label: string;
  value: string;
  detail?: string;
}) {
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4" data-testid={testid}>
      <div className="text-sm text-zinc-500">{label}</div>
      <div className="mt-1 text-3xl font-semibold tabular-nums">{value}</div>
      {detail ? <div className="mt-1 text-xs text-zinc-500">{detail}</div> : null}
    </div>
  );
}

function SpendTable({ testid, title, rows, noun }: { testid: string; title: string; rows: SpendRow[]; noun: string }) {
  return (
    <div className="rounded-lg border border-zinc-200 bg-white p-4" data-testid={testid}>
      <h2 className="text-sm font-medium text-zinc-700">{title}</h2>
      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-zinc-500">No AI runs in the last 30 days.</p>
      ) : (
        <table className="mt-3 w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-zinc-500">
              <th className="pb-2 font-medium">{noun}</th>
              <th className="pb-2 text-right font-medium">Runs</th>
              <th className="pb-2 text-right font-medium">Spend</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {rows.map((r) => (
              <tr key={r.key} className="border-t border-zinc-100">
                <td className="py-1.5 pr-2 font-mono text-xs text-zinc-700">{r.key}</td>
                <td className="py-1.5 text-right">{r.runs}</td>
                <td className="py-1.5 text-right">{usd(r.costUsd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export function AnalyticsClient() {
  const [data, setData] = useState<AnalyticsPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const res = await fetch("/api/analytics", { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const payload = (await res.json()) as AnalyticsPayload;
        if (!cancelled) {
          setData(payload);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      }
    }
    void load();
    const timer = setInterval(() => void load(), 10000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  if (error) {
    return <p className="mt-6 text-sm text-red-600">Failed to load analytics: {error}</p>;
  }
  if (data === null) {
    return <p className="mt-6 text-sm text-zinc-500">Loading…</p>;
  }

  const { email, scrape, spendByModel, spendByTask, jobs, windowDays } = data;
  const maxDay = Math.max(1, ...email.sendsByDay.map((d) => d.count));
  const firstDay = email.sendsByDay[0]?.date ?? "";
  const lastDay = email.sendsByDay[email.sendsByDay.length - 1]?.date ?? "";

  return (
    <div className="mt-6 space-y-4">
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <StatCard testid="stat-sends" label={`Sends (${windowDays}d)`} value={String(email.sends)} />
        <StatCard testid="stat-replies" label={`Replies (${windowDays}d)`} value={String(email.replies)} />
        <StatCard testid="stat-reply-rate" label="Reply rate" value={pct(email.replyRate)} />
        <StatCard
          testid="stat-scrape"
          label="Scrape success"
          value={pct(scrape.successRate)}
          detail={`${scrape.done} done · ${scrape.failed} failed · ${scrape.queued + scrape.running} pending`}
        />
      </div>

      <div className="rounded-lg border border-zinc-200 bg-white p-4">
        <div className="flex items-baseline justify-between">
          <h2 className="text-sm font-medium text-zinc-700">Sends per day</h2>
          <span className="text-xs text-zinc-500" data-testid="sends-summary">
            {email.sends} sends · {firstDay} → {lastDay}
          </span>
        </div>
        <div className="mt-4 flex h-32 items-end gap-px" data-testid="sends-chart">
          {email.sendsByDay.map((d) => (
            <div
              key={d.date}
              title={`${d.date}: ${d.count} sends`}
              className="min-w-0 flex-1 rounded-sm bg-sky-600"
              style={{ height: d.count > 0 ? `${Math.max(6, (d.count / maxDay) * 100)}%` : "1px" }}
            />
          ))}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <SpendTable testid="spend-task-table" title="AI spend by task" rows={spendByTask} noun="Task" />
        <SpendTable testid="spend-model-table" title="AI spend by model" rows={spendByModel} noun="Model" />
      </div>

      <div className="rounded-lg border border-zinc-200 bg-white p-4">
        <h2 className="text-sm font-medium text-zinc-700">Job status</h2>
        <div className="mt-3 flex flex-wrap gap-2" data-testid="jobs-queues">
          {jobs.queues.map((q) => (
            <div
              key={q.queue}
              data-testid={`job-${q.queue}`}
              className={`rounded-md border px-3 py-2 text-xs ${
                q.failed > 0 ? "border-red-200 bg-red-50" : "border-zinc-200 bg-zinc-50"
              }`}
            >
              <div className="font-mono text-zinc-700">{q.queue}</div>
              <div className="mt-1 flex gap-2 tabular-nums text-zinc-500">
                <span>{q.waiting} waiting</span>
                <span>{q.active} active</span>
                <span className={q.failed > 0 ? "font-semibold text-red-600" : ""}>{q.failed} failed</span>
                <span>{q.completed} done</span>
              </div>
            </div>
          ))}
        </div>
        {jobs.failed.length === 0 ? (
          <p className="mt-4 text-sm text-zinc-500" data-testid="failed-jobs-empty">
            No failed jobs.
          </p>
        ) : (
          <table className="mt-4 w-full text-sm" data-testid="failed-jobs">
            <thead>
              <tr className="text-left text-xs text-zinc-500">
                <th className="pb-2 font-medium">Queue</th>
                <th className="pb-2 font-medium">Job</th>
                <th className="pb-2 font-medium">Error</th>
                <th className="pb-2 text-right font-medium">Failed at</th>
              </tr>
            </thead>
            <tbody>
              {jobs.failed.map((job) => (
                <tr key={`${job.queue}:${job.id}`} className="border-t border-zinc-100" data-testid="failed-job-row">
                  <td className="py-1.5 pr-2 font-mono text-xs text-zinc-700">{job.queue}</td>
                  <td className="py-1.5 pr-2 font-mono text-xs text-zinc-700">
                    {job.name}
                    <span className="text-zinc-400"> #{job.id}</span>
                  </td>
                  <td className="max-w-xs truncate py-1.5 pr-2 text-xs text-red-600">{job.reason}</td>
                  <td className="py-1.5 text-right text-xs text-zinc-500">
                    {job.at ? new Date(job.at).toLocaleString() : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
