"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

type Citation = { claim: string; sourceUrl: string };

type ResearchRow = {
  id: string;
  notes: string;
  citations: unknown;
  runId: string | null;
  createdAt: string;
};

type AiRunRow = {
  id: string;
  provider: string;
  model: string;
  task: string;
  status: string;
  tokensIn: number;
  tokensOut: number;
  costUsd: string | number;
  latencyMs: number | null;
  error: string | null;
  createdAt: string;
};

type MessageRow = {
  id: string;
  direction: string;
  status: string;
  classification: string | null;
  subject: string;
  body: string;
  fromAddress: string | null;
  toAddress: string | null;
  sentAt: string | null;
  receivedAt: string | null;
  error: string | null;
  campaignName: string;
  at: string;
};

type LeadDetail = {
  lead: {
    id: string;
    name: string;
    title: string | null;
    email: string | null;
    emailConfidence: string;
    stage: string;
    score: number | null;
    scoreRationale: unknown;
    notes: string | null;
    company: {
      name: string;
      domain: string | null;
      industry: string | null;
      sizeBand: string | null;
      location: string | null;
      description: string | null;
      website: string | null;
    } | null;
    sourceRecords: { id: string; adapter: string; sourceUrl: string }[];
    research: ResearchRow[];
  };
  aiRuns: AiRunRow[];
  messages: MessageRow[];
};

const stageStyles: Record<string, string> = {
  DISCOVERED: "bg-zinc-100 text-zinc-600",
  ENRICHED: "bg-sky-100 text-sky-700",
  SCORED: "bg-indigo-100 text-indigo-700",
  READY: "bg-emerald-100 text-emerald-700",
  SENT: "bg-amber-100 text-amber-700",
  REPLIED: "bg-teal-100 text-teal-700",
  QUALIFIED: "bg-emerald-100 text-emerald-700",
  WON: "bg-green-100 text-green-700",
  LOST: "bg-zinc-200 text-zinc-600",
};

const confidenceStyles: Record<string, string> = {
  NOT_FOUND: "bg-zinc-100 text-zinc-600",
  PATTERN_GUESS: "bg-amber-100 text-amber-700",
  FOUND_ON_SITE: "bg-sky-100 text-sky-700",
  VERIFIED: "bg-green-100 text-green-700",
};

const runStatusStyles: Record<string, string> = {
  RUNNING: "bg-amber-100 text-amber-700",
  SUCCEEDED: "bg-green-100 text-green-700",
  FAILED: "bg-red-100 text-red-700",
};

const classificationStyles: Record<string, string> = {
  interested: "bg-green-100 text-green-700",
  not_interested: "bg-red-100 text-red-700",
  auto_reply: "bg-sky-100 text-sky-700",
  other: "bg-zinc-200 text-zinc-600",
};

const messageStatusStyles: Record<string, string> = {
  FAILED: "bg-red-100 text-red-700",
  BOUNCED: "bg-red-100 text-red-700",
  PENDING: "bg-amber-100 text-amber-700",
};

function normalizeCitations(value: unknown): Citation[] {
  if (!Array.isArray(value)) return [];
  const out: Citation[] = [];
  for (const item of value) {
    if (item && typeof item === "object") {
      const rec = item as Record<string, unknown>;
      if (typeof rec.claim === "string" && typeof rec.sourceUrl === "string") {
        out.push({ claim: rec.claim, sourceUrl: rec.sourceUrl });
      }
    }
  }
  return out;
}

function normalizeRationale(
  value: unknown,
): { rationale: string | null; tags: string[]; disqualifiers: string[] } | null {
  if (!value || typeof value !== "object") return null;
  const rec = value as Record<string, unknown>;
  const strings = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  return {
    rationale: typeof rec.rationale === "string" ? rec.rationale : null,
    tags: strings(rec.tags),
    disqualifiers: strings(rec.disqualifiers),
  };
}

function formatUsd(value: string | number): string {
  const n = Number(value);
  return n >= 0.01 ? `$${n.toFixed(2)}` : `$${n.toFixed(6)}`;
}

function Panel(props: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-zinc-200 bg-white">
      <h2 className="border-b border-zinc-100 px-5 py-3 text-sm font-semibold text-zinc-800">
        {props.title}
      </h2>
      <div className="px-5 py-4">{props.children}</div>
    </section>
  );
}

type PendingTask = "enrich" | "score";

export function LeadDetailClient({ leadId }: { leadId: string }) {
  const [detail, setDetail] = useState<LeadDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingTask, setPendingTask] = useState<PendingTask | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const pendingSinceRef = useRef<number | null>(null);
  const pendingTaskRef = useRef<PendingTask | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const trailingRefreshRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshRef = useRef<(() => Promise<void>) | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`/api/leads/${leadId}`, { cache: "no-store" });
      if (res.status === 404) throw new Error("Lead not found");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const payload = (await res.json()) as LeadDetail;
      setDetail(payload);
      setError(null);
      const since = pendingSinceRef.current;
      const wanted = pendingTaskRef.current;
      if (since !== null && wanted !== null) {
        const started = payload.aiRuns.some(
          (run) => run.task === wanted && Date.parse(run.createdAt) >= since,
        );
        if (started) {
          pendingSinceRef.current = null;
          pendingTaskRef.current = null;
          if (timeoutRef.current) {
            clearTimeout(timeoutRef.current);
            timeoutRef.current = null;
          }
          setPendingTask(null);
          // The AiRun row flips to DONE milliseconds before the lead row is
          // written; one trailing refresh lands the final stage/score.
          if (trailingRefreshRef.current) clearTimeout(trailingRefreshRef.current);
          trailingRefreshRef.current = setTimeout(() => {
            trailingRefreshRef.current = null;
            void refreshRef.current?.();
          }, 1_500);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [leadId]);

  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  useEffect(() => {
    async function initialLoad() {
      await refresh();
    }
    void initialLoad();
  }, [refresh]);

  const hasRunningRun = detail?.aiRuns.some((run) => run.status === "RUNNING") ?? false;
  const shouldPoll = pendingTask !== null || hasRunningRun;

  useEffect(() => {
    if (!shouldPoll) return;
    const timer = setInterval(() => void refresh(), 2500);
    return () => clearInterval(timer);
  }, [shouldPoll, refresh]);

  useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      if (trailingRefreshRef.current) clearTimeout(trailingRefreshRef.current);
    };
  }, []);

  const trigger = useCallback(
    async (task: PendingTask) => {
      setActionError(null);
      let res: Response;
      try {
        res = await fetch(`/api/leads/${leadId}/${task}`, { method: "POST" });
      } catch (err) {
        setActionError(err instanceof Error ? err.message : String(err));
        return;
      }
      if (res.status === 404) {
        setActionError("Lead not found");
        return;
      }
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setActionError(body?.error ?? `HTTP ${res.status}`);
        return;
      }
      pendingSinceRef.current = Date.now() - 5_000;
      pendingTaskRef.current = task;
      setPendingTask(task);
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      timeoutRef.current = setTimeout(() => {
        pendingSinceRef.current = null;
        pendingTaskRef.current = null;
        timeoutRef.current = null;
        setPendingTask(null);
        setActionError("No AI run started after 60s — is the worker running?");
      }, 60_000);
      void refresh();
    },
    [leadId, refresh],
  );

  if (error && !detail) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 px-5 py-4">
        <p className="text-sm text-red-700">Failed to load lead: {error}</p>
        <button
          type="button"
          onClick={() => void refresh()}
          className="mt-3 rounded-md border border-red-300 px-3 py-1.5 text-sm text-red-700 hover:bg-red-100"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!detail) {
    return <p className="text-sm text-zinc-500">Loading lead…</p>;
  }

  const lead = detail.lead;
  const rationale = normalizeRationale(lead.scoreRationale);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <Link href="/leads" className="text-sm text-zinc-500 hover:text-zinc-800">
            ← Back to leads
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-xl font-semibold text-zinc-900">{lead.name}</h1>
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                stageStyles[lead.stage] ?? "bg-zinc-100 text-zinc-600"
              }`}
            >
              {lead.stage}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void trigger("enrich")}
            disabled={pendingTask !== null}
            className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50"
          >
            {pendingTask === "enrich" ? "Enriching…" : "Enrich"}
          </button>
          <button
            type="button"
            onClick={() => void trigger("score")}
            disabled={pendingTask !== null}
            className="rounded-md border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
          >
            {pendingTask === "score" ? "Scoring…" : "Score"}
          </button>
        </div>
      </div>

      {pendingTask ? (
        <p className="rounded-md bg-amber-50 px-4 py-2 text-sm text-amber-700">
          {pendingTask} queued — waiting for the worker to start a run…
        </p>
      ) : null}
      {actionError ? (
        <p className="rounded-md bg-red-50 px-4 py-2 text-sm text-red-700">{actionError}</p>
      ) : null}
      {error ? (
        <p className="rounded-md bg-red-50 px-4 py-2 text-sm text-red-700">
          Refresh failed: {error}
        </p>
      ) : null}

      <div className="grid gap-6 md:grid-cols-2">
        <Panel title="Contact & company">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <div>
              <dt className="text-xs uppercase text-zinc-400">Title</dt>
              <dd className="text-zinc-800">{lead.title ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase text-zinc-400">Email</dt>
              <dd className="flex items-center gap-2 text-zinc-800">
                <span>{lead.email ?? "—"}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    confidenceStyles[lead.emailConfidence] ?? "bg-zinc-100 text-zinc-600"
                  }`}
                >
                  {lead.emailConfidence}
                </span>
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase text-zinc-400">Company</dt>
              <dd className="text-zinc-800">{lead.company?.name ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase text-zinc-400">Domain</dt>
              <dd className="text-zinc-800">{lead.company?.domain ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase text-zinc-400">Industry</dt>
              <dd className="text-zinc-800">{lead.company?.industry ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase text-zinc-400">Size</dt>
              <dd className="text-zinc-800">{lead.company?.sizeBand ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase text-zinc-400">Location</dt>
              <dd className="text-zinc-800">{lead.company?.location ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase text-zinc-400">Website</dt>
              <dd className="text-zinc-800">
                {lead.company?.website ? (
                  <a
                    href={lead.company.website}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sky-600 hover:underline"
                  >
                    {lead.company.website}
                  </a>
                ) : (
                  "—"
                )}
              </dd>
            </div>
            <div className="col-span-2">
              <dt className="text-xs uppercase text-zinc-400">Description</dt>
              <dd className="text-zinc-800">{lead.company?.description ?? "—"}</dd>
            </div>
            <div className="col-span-2">
              <dt className="text-xs uppercase text-zinc-400">Sources</dt>
              <dd className="flex flex-wrap gap-2 pt-1">
                {lead.sourceRecords.map((s) => (
                  <a
                    key={s.id}
                    href={s.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded bg-zinc-100 px-2 py-0.5 text-xs text-zinc-600 hover:bg-zinc-200"
                  >
                    {s.adapter} ↗
                  </a>
                ))}
              </dd>
            </div>
          </dl>
        </Panel>

        <Panel title="Score">
          {lead.score === null ? (
            <p className="text-sm text-zinc-500">Not scored yet — run Score.</p>
          ) : (
            <div className="space-y-3">
              <div className="flex items-baseline gap-3">
                <span className="text-3xl font-semibold text-zinc-900">{lead.score}</span>
                <span className="text-sm text-zinc-400">/ 100</span>
              </div>
              {rationale?.rationale ? (
                <p className="text-sm leading-relaxed text-zinc-700">{rationale.rationale}</p>
              ) : null}
              {rationale && rationale.tags.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {rationale.tags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded bg-indigo-50 px-2 py-0.5 text-xs text-indigo-700"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              ) : null}
              {rationale && rationale.disqualifiers.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {rationale.disqualifiers.map((tag) => (
                    <span
                      key={tag}
                      className="rounded bg-red-50 px-2 py-0.5 text-xs text-red-700"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          )}
        </Panel>
      </div>

      <Panel title="Messages">
        {detail.messages.length === 0 ? (
          <p className="text-sm text-zinc-500">
            No messages yet — approve a campaign draft and send to start a thread.
          </p>
        ) : (
          <div className="space-y-3">
            {detail.messages.map((m) => (
              <details
                key={m.id}
                className="rounded-lg border border-zinc-200 bg-white"
                data-testid={`message-${m.direction.toLowerCase()}`}
              >
                <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-3 py-2">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      m.direction === "OUTBOUND"
                        ? "bg-amber-100 text-amber-700"
                        : "bg-teal-100 text-teal-700"
                    }`}
                  >
                    {m.direction === "OUTBOUND" ? "OUT" : "IN"}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm text-zinc-800">
                    {m.subject || "(no subject)"}
                  </span>
                  {m.classification ? (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        classificationStyles[m.classification] ?? "bg-zinc-100 text-zinc-600"
                      }`}
                    >
                      {m.classification.replace("_", " ")}
                    </span>
                  ) : null}
                  {messageStatusStyles[m.status] ? (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        messageStatusStyles[m.status]
                      }`}
                    >
                      {m.status.toLowerCase()}
                    </span>
                  ) : null}
                  <span className="text-xs text-zinc-400">
                    {new Date(m.at).toLocaleString()}
                  </span>
                </summary>
                <div className="space-y-1.5 border-t border-zinc-100 px-3 py-3">
                  <p className="text-xs text-zinc-500">
                    {m.fromAddress ?? "?"} → {m.toAddress ?? "?"} · {m.campaignName}
                  </p>
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-zinc-700">
                    {m.body}
                  </p>
                  {m.error ? (
                    <p className="text-xs text-red-600">{m.error}</p>
                  ) : null}
                </div>
              </details>
            ))}
          </div>
        )}
      </Panel>

      <Panel title="Research">
        {lead.research.length === 0 ? (
          <p className="text-sm text-zinc-500">No research yet — run Enrich.</p>
        ) : (
          <div className="space-y-5">
            {lead.research.map((entry) => {
              const citations = normalizeCitations(entry.citations);
              return (
                <div key={entry.id} className="space-y-2">
                  <p className="text-xs text-zinc-400">
                    {new Date(entry.createdAt).toLocaleString()}
                  </p>
                  <p className="text-sm leading-relaxed text-zinc-700">{entry.notes}</p>
                  {citations.length === 0 ? (
                    <p className="text-xs text-zinc-400">No citations.</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {citations.map((citation, index) => (
                        <li key={`${entry.id}-${index}`} className="text-sm">
                          <span className="text-zinc-600">{citation.claim}</span>{" "}
                          <a
                            href={citation.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-sky-600 hover:underline"
                          >
                            {citation.sourceUrl}
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Panel>

      <Panel title="AI run history">
        {detail.aiRuns.length === 0 ? (
          <p className="text-sm text-zinc-500">No AI runs yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-zinc-100 text-xs uppercase text-zinc-400">
                <tr>
                  <th className="px-2 py-2">Time</th>
                  <th className="px-2 py-2">Task</th>
                  <th className="px-2 py-2">Provider / model</th>
                  <th className="px-2 py-2 text-right">Tokens in/out</th>
                  <th className="px-2 py-2 text-right">Cost</th>
                  <th className="px-2 py-2 text-right">Latency</th>
                  <th className="px-2 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-50">
                {detail.aiRuns.map((run) => (
                  <tr key={run.id} className="align-top">
                    <td className="whitespace-nowrap px-2 py-2 text-xs text-zinc-500">
                      {new Date(run.createdAt).toLocaleTimeString()}
                    </td>
                    <td className="px-2 py-2 text-zinc-700">{run.task}</td>
                    <td className="px-2 py-2 text-zinc-700">
                      {run.provider} · {run.model}
                    </td>
                    <td className="px-2 py-2 text-right text-zinc-600">
                      {run.tokensIn} / {run.tokensOut}
                    </td>
                    <td className="px-2 py-2 text-right text-zinc-600">
                      {formatUsd(run.costUsd)}
                    </td>
                    <td className="px-2 py-2 text-right text-zinc-600">
                      {run.latencyMs === null ? "—" : `${run.latencyMs} ms`}
                    </td>
                    <td className="px-2 py-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                          runStatusStyles[run.status] ?? "bg-zinc-100 text-zinc-600"
                        }`}
                      >
                        {run.status}
                      </span>
                      {run.error ? (
                        <p className="mt-1 max-w-64 break-words text-xs text-red-600">
                          {run.error}
                        </p>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
