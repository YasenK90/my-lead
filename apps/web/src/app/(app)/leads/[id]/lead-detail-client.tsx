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
  DISCOVERED: "chip-neutral",
  ENRICHED: "chip-info",
  SCORED: "chip-violet",
  READY: "chip-ok",
  SENT: "chip-solar",
  REPLIED: "chip-ok",
  QUALIFIED: "chip-ok",
  WON: "chip-ok",
  LOST: "chip-bad",
};

const confidenceStyles: Record<string, string> = {
  NOT_FOUND: "chip-neutral",
  PATTERN_GUESS: "chip-warn",
  FOUND_ON_SITE: "chip-info",
  VERIFIED: "chip-ok",
};

const runStatusStyles: Record<string, string> = {
  RUNNING: "chip-warn",
  SUCCEEDED: "chip-ok",
  FAILED: "chip-bad",
};

const classificationStyles: Record<string, string> = {
  interested: "chip-ok",
  not_interested: "chip-bad",
  auto_reply: "chip-info",
  other: "chip-neutral",
};

const messageStatusStyles: Record<string, string> = {
  FAILED: "chip-bad",
  BOUNCED: "chip-bad",
  PENDING: "chip-warn",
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
    <section className="panel">
      <h2 className="card-title border-b border-border px-5 py-3">{props.title}</h2>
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
      <div className="error-box">
        <p>Failed to load lead: {error}</p>
        <button
          type="button"
          onClick={() => void refresh()}
          className="btn btn-danger mt-3"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!detail) {
    return <p className="text-sm text-ink-2">Loading lead…</p>;
  }

  const lead = detail.lead;
  const rationale = normalizeRationale(lead.scoreRationale);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <Link href="/leads" className="text-sm text-ink-3 hover:text-ink">
            ← Back to leads
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="page-title">{lead.name}</h1>
            <span className={`chip ${stageStyles[lead.stage] ?? "chip-neutral"}`}>
              {lead.stage}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void trigger("enrich")}
            disabled={pendingTask !== null}
            className="btn btn-primary"
          >
            {pendingTask === "enrich" ? "Enriching…" : "Enrich"}
          </button>
          <button
            type="button"
            onClick={() => void trigger("score")}
            disabled={pendingTask !== null}
            className="btn btn-secondary"
          >
            {pendingTask === "score" ? "Scoring…" : "Score"}
          </button>
        </div>
      </div>

      {pendingTask ? (
        <p className="rounded-md border border-[rgba(255,169,46,0.35)] bg-[rgba(255,169,46,0.1)] px-4 py-2 text-sm text-solar">
          {pendingTask} queued — waiting for the worker to start a run…
        </p>
      ) : null}
      {actionError ? <p className="error-box">{actionError}</p> : null}
      {error ? (
        <p className="error-box">Refresh failed: {error}</p>
      ) : null}

      <div className="grid gap-6 md:grid-cols-2">
        <Panel title="Contact & company">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <div>
              <dt className="micro">Title</dt>
              <dd className="text-ink">{lead.title ?? "—"}</dd>
            </div>
            <div>
              <dt className="micro">Email</dt>
              <dd className="flex flex-wrap items-center gap-2 text-ink">
                <span className="num break-all">{lead.email ?? "—"}</span>
                <span
                  className={`chip ${
                    confidenceStyles[lead.emailConfidence] ?? "chip-neutral"
                  }`}
                >
                  {lead.emailConfidence}
                </span>
              </dd>
            </div>
            <div>
              <dt className="micro">Company</dt>
              <dd className="text-ink">{lead.company?.name ?? "—"}</dd>
            </div>
            <div>
              <dt className="micro">Domain</dt>
              <dd className="num text-ink">{lead.company?.domain ?? "—"}</dd>
            </div>
            <div>
              <dt className="micro">Industry</dt>
              <dd className="text-ink">{lead.company?.industry ?? "—"}</dd>
            </div>
            <div>
              <dt className="micro">Size</dt>
              <dd className="text-ink">{lead.company?.sizeBand ?? "—"}</dd>
            </div>
            <div>
              <dt className="micro">Location</dt>
              <dd className="text-ink">{lead.company?.location ?? "—"}</dd>
            </div>
            <div>
              <dt className="micro">Website</dt>
              <dd className="text-ink">
                {lead.company?.website ? (
                  <a
                    href={lead.company.website}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="link"
                  >
                    {lead.company.website}
                  </a>
                ) : (
                  "—"
                )}
              </dd>
            </div>
            <div className="col-span-2">
              <dt className="micro">Description</dt>
              <dd className="text-ink">{lead.company?.description ?? "—"}</dd>
            </div>
            <div className="col-span-2">
              <dt className="micro">Sources</dt>
              <dd className="flex flex-wrap gap-2 pt-1">
                {lead.sourceRecords.map((s) => (
                  <a
                    key={s.id}
                    href={s.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="chip chip-neutral"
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
            <p className="text-sm text-ink-2">Not scored yet — run Score.</p>
          ) : (
            <div className="space-y-3">
              <div className="flex items-baseline gap-3">
                <span className="num text-4xl font-semibold text-solar">
                  {lead.score}
                </span>
                <span className="num text-sm text-ink-3">/ 100</span>
              </div>
              {rationale?.rationale ? (
                <p className="text-sm leading-relaxed text-ink-2">
                  {rationale.rationale}
                </p>
              ) : null}
              {rationale && rationale.tags.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {rationale.tags.map((tag) => (
                    <span key={tag} className="chip chip-violet">
                      {tag}
                    </span>
                  ))}
                </div>
              ) : null}
              {rationale && rationale.disqualifiers.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {rationale.disqualifiers.map((tag) => (
                    <span key={tag} className="chip chip-bad">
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
          <p className="text-sm text-ink-2">
            No messages yet — approve a campaign draft and send to start a thread.
          </p>
        ) : (
          <div className="space-y-3">
            {detail.messages.map((m) => (
              <details
                key={m.id}
                className="rounded-lg border border-border bg-surface-2"
                data-testid={`message-${m.direction.toLowerCase()}`}
              >
                <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-3 py-2">
                  <span
                    className={`chip ${
                      m.direction === "OUTBOUND" ? "chip-solar" : "chip-info"
                    }`}
                  >
                    {m.direction === "OUTBOUND" ? "OUT" : "IN"}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm text-ink">
                    {m.subject || "(no subject)"}
                  </span>
                  {m.classification ? (
                    <span
                      className={`chip ${
                        classificationStyles[m.classification] ?? "chip-neutral"
                      }`}
                    >
                      {m.classification.replace("_", " ")}
                    </span>
                  ) : null}
                  {messageStatusStyles[m.status] ? (
                    <span className={`chip ${messageStatusStyles[m.status]}`}>
                      {m.status.toLowerCase()}
                    </span>
                  ) : null}
                  <span className="num text-xs text-ink-3">
                    {new Date(m.at).toLocaleString()}
                  </span>
                </summary>
                <div className="space-y-1.5 border-t border-border px-3 py-3">
                  <p className="num text-xs text-ink-3">
                    {m.fromAddress ?? "?"} → {m.toAddress ?? "?"} · {m.campaignName}
                  </p>
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink-2">
                    {m.body}
                  </p>
                  {m.error ? (
                    <p className="text-xs text-bad">{m.error}</p>
                  ) : null}
                </div>
              </details>
            ))}
          </div>
        )}
      </Panel>

      <Panel title="Research">
        {lead.research.length === 0 ? (
          <p className="text-sm text-ink-2">No research yet — run Enrich.</p>
        ) : (
          <div className="space-y-5">
            {lead.research.map((entry) => {
              const citations = normalizeCitations(entry.citations);
              return (
                <div key={entry.id} className="space-y-2">
                  <p className="num text-xs text-ink-3">
                    {new Date(entry.createdAt).toLocaleString()}
                  </p>
                  <p className="text-sm leading-relaxed text-ink-2">
                    {entry.notes}
                  </p>
                  {citations.length === 0 ? (
                    <p className="text-xs text-ink-3">No citations.</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {citations.map((citation, index) => (
                        <li key={`${entry.id}-${index}`} className="text-sm">
                          <span className="text-ink-2">{citation.claim}</span>{" "}
                          <a
                            href={citation.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="link"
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
          <p className="text-sm text-ink-2">No AI runs yet.</p>
        ) : (
          <div className="-mx-5 -my-4 overflow-x-auto px-5 py-4">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Task</th>
                  <th>Provider / model</th>
                  <th className="text-right">Tokens in/out</th>
                  <th className="text-right">Cost</th>
                  <th className="text-right">Latency</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {detail.aiRuns.map((run) => (
                  <tr key={run.id} className="align-top">
                    <td className="num whitespace-nowrap text-xs text-ink-3">
                      {new Date(run.createdAt).toLocaleTimeString()}
                    </td>
                    <td className="num text-ink-2">{run.task}</td>
                    <td className="num text-ink-2">
                      {run.provider} · {run.model}
                    </td>
                    <td className="num text-right text-ink-2">
                      {run.tokensIn} / {run.tokensOut}
                    </td>
                    <td className="num text-right text-ink-2">
                      {formatUsd(run.costUsd)}
                    </td>
                    <td className="num text-right text-ink-2">
                      {run.latencyMs === null ? "—" : `${run.latencyMs} ms`}
                    </td>
                    <td>
                      <span
                        className={`chip ${runStatusStyles[run.status] ?? "chip-neutral"}`}
                      >
                        {run.status}
                      </span>
                      {run.error ? (
                        <p className="mt-1 max-w-64 break-words text-xs text-bad">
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
