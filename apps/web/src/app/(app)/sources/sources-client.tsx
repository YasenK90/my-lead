"use client";

import { useEffect, useState } from "react";
import { SOURCE_ADAPTERS, type SourceAdapter } from "@/lib/sources-schema";

type JobRow = {
  id: string;
  adapter: string;
  status: "QUEUED" | "RUNNING" | "DONE" | "FAILED";
  totalFound: number | null;
  ingested: number | null;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
};

type LogEntry = { ts?: string; level: string; msg: string };

type JobDetail = JobRow & { log: LogEntry[] };

const ADAPTER_LABELS: Record<SourceAdapter, string> = {
  greenhouse: "Greenhouse board",
  lever: "Lever postings",
  ashby: "Ashby board",
  bing: "Bing search",
  company_crawl: "Company site crawl",
};

const PARAM_FIELDS: Record<
  SourceAdapter,
  { key: string; label: string; placeholder?: string; type?: "text" | "number" }[]
> = {
  greenhouse: [{ key: "board_token", label: "Board token", placeholder: "gitlab" }],
  lever: [{ key: "company", label: "Company slug", placeholder: "leverdemo" }],
  ashby: [{ key: "board_name", label: "Board name", placeholder: "ramp" }],
  bing: [
    { key: "query", label: "Search query", placeholder: "B2B SaaS lead generation tools" },
    { key: "max_results", label: "Max results (1-50)", type: "number" },
  ],
  company_crawl: [
    { key: "url", label: "Start URL", placeholder: "https://example.com" },
    { key: "max_pages", label: "Max pages (1-50)", type: "number" },
  ],
};

const input =
  "rounded-md border border-zinc-300 px-3 py-2 text-base text-zinc-900 focus:border-zinc-500 focus:outline-none";
const label = "flex flex-col gap-1 text-sm font-medium text-zinc-700";

const STATUS_STYLES: Record<JobRow["status"], string> = {
  QUEUED: "bg-zinc-100 text-zinc-600",
  RUNNING: "bg-amber-100 text-amber-700",
  DONE: "bg-emerald-100 text-emerald-700",
  FAILED: "bg-red-100 text-red-700",
};

async function fetchJobs(): Promise<JobRow[]> {
  const res = await fetch("/api/sources", { cache: "no-store" });
  if (!res.ok) throw new Error(`jobs list HTTP ${res.status}`);
  const data = (await res.json()) as { jobs: JobRow[] };
  return data.jobs;
}

async function fetchJob(id: string): Promise<JobDetail> {
  const res = await fetch(`/api/sources/${id}`, { cache: "no-store" });
  if (!res.ok) throw new Error(`job detail HTTP ${res.status}`);
  return (await res.json()) as JobDetail;
}

export function SourcesClient() {
  const [adapter, setAdapter] = useState<SourceAdapter>("greenhouse");
  const [values, setValues] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [jobs, setJobs] = useState<JobRow[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<JobDetail | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function tick() {
      try {
        const list = await fetchJobs();
        if (!cancelled) setJobs(list);
        if (selectedId) {
          const job = await fetchJob(selectedId);
          if (!cancelled && job.id === selectedId) setDetail(job);
        }
      } catch {
        // transient polling failure; next tick retries
      }
    }
    void tick();
    const timer = setInterval(() => void tick(), 2000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [selectedId]);

  function selectJob(id: string) {
    setSelectedId(id);
    setDetail(null);
  }

  async function launch(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);
    const params: Record<string, unknown> = {};
    for (const field of PARAM_FIELDS[adapter]) {
      const raw = (values[field.key] ?? "").trim();
      if (raw === "") continue;
      params[field.key] = field.type === "number" ? Number(raw) : raw;
    }
    const res = await fetch("/api/sources", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ adapter, params }),
    });
    setSubmitting(false);
    if (res.status === 202) {
      const data = (await res.json()) as { id: string };
      selectJob(data.id);
      setJobs(await fetchJobs());
    } else {
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      setFormError(data?.error ?? `Launch failed (HTTP ${res.status})`);
    }
  }

  return (
    <div className="space-y-6">
      <form onSubmit={launch} className="space-y-4 rounded-lg border border-zinc-200 bg-white p-5">
        <div className="flex flex-wrap items-end gap-4">
          <label className={`${label} min-w-56`}>
            Adapter
            <select
              value={adapter}
              onChange={(e) => {
                setAdapter(e.target.value as SourceAdapter);
                setValues({});
                setFormError(null);
              }}
              className={input}
            >
              {SOURCE_ADAPTERS.map((a) => (
                <option key={a} value={a}>
                  {ADAPTER_LABELS[a]}
                </option>
              ))}
            </select>
          </label>
          {PARAM_FIELDS[adapter].map((field) => (
            <label key={field.key} className={`${label} min-w-56 flex-1`}>
              {field.label}
              <input
                type={field.type ?? "text"}
                value={values[field.key] ?? ""}
                placeholder={field.placeholder}
                onChange={(e) =>
                  setValues((v) => ({ ...v, [field.key]: e.target.value }))
                }
                className={input}
              />
            </label>
          ))}
          <button
            type="submit"
            disabled={submitting}
            className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50"
          >
            {submitting ? "Launching…" : "Run scrape"}
          </button>
        </div>
        {formError ? <p className="text-sm text-red-600">{formError}</p> : null}
      </form>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="overflow-hidden rounded-lg border border-zinc-200 bg-white">
          <header className="border-b border-zinc-200 px-4 py-3 text-sm font-semibold text-zinc-900">
            Jobs
          </header>
          {jobs.length === 0 ? (
            <p className="px-4 py-6 text-sm text-zinc-500">No scrape jobs yet.</p>
          ) : (
            <ul className="divide-y divide-zinc-100">
              {jobs.map((job) => (
                <li key={job.id}>
                  <button
                    onClick={() => selectJob(job.id)}
                    className={`flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-zinc-50 ${
                      selectedId === job.id ? "bg-zinc-50" : ""
                    }`}
                  >
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLES[job.status]}`}
                    >
                      {job.status}
                    </span>
                    <span className="flex-1 truncate text-sm text-zinc-800">{job.adapter}</span>
                    <span className="text-xs text-zinc-500">
                      {job.totalFound != null ? `${job.totalFound} found` : ""}
                      {job.ingested != null ? ` · ${job.ingested} ingested` : ""}
                    </span>
                    <span className="text-xs text-zinc-400">
                      {new Date(job.createdAt).toLocaleString()}
                    </span>
                  </button>
                  {job.error ? (
                    <p className="px-4 pb-2 text-xs text-red-600">{job.error}</p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-lg border border-zinc-200 bg-white">
          <header className="border-b border-zinc-200 px-4 py-3 text-sm font-semibold text-zinc-900">
            Log
          </header>
          {!selectedId ? (
            <p className="px-4 py-6 text-sm text-zinc-500">Select a job to view its log.</p>
          ) : !detail || detail.id !== selectedId ? (
            <p className="px-4 py-6 text-sm text-zinc-500">Loading…</p>
          ) : detail.log.length === 0 ? (
            <p className="px-4 py-6 text-sm text-zinc-500">No log entries yet.</p>
          ) : (
            <ul className="max-h-96 divide-y divide-zinc-100 overflow-y-auto">
              {detail.log.map((entry, i) => (
                <li key={i} className="flex gap-3 px-4 py-2 text-xs">
                  <span className="w-16 shrink-0 uppercase text-zinc-400">{entry.level}</span>
                  <span className="flex-1 whitespace-pre-wrap break-words text-zinc-700">
                    {entry.msg}
                  </span>
                  <span className="shrink-0 text-zinc-400">
                    {entry.ts ? new Date(entry.ts).toLocaleTimeString() : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
