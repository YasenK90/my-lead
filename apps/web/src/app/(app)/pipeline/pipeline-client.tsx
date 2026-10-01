"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { STAGES, STAGE_STYLES, type PipelineStage } from "@/lib/pipeline-stages";
import { moveLeadStage } from "./actions";

type BoardLead = {
  id: string;
  name: string;
  title: string | null;
  email: string | null;
  score: number | null;
  stage: PipelineStage;
  updatedAt: string;
  company: { name: string } | null;
};

type BoardData = {
  counts: Record<PipelineStage, number>;
  leads: BoardLead[];
};

type CampaignOption = { id: string; name: string };

type DrawerLead = {
  id: string;
  name: string;
  title: string | null;
  email: string | null;
  emailConfidence: string;
  stage: PipelineStage;
  score: number | null;
  scoreRationale: unknown;
  notes: string | null;
  updatedAt: string;
  company: { name: string } | null;
};

function rationaleText(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "rationale" in value) {
    const inner = (value as { rationale: unknown }).rationale;
    if (typeof inner === "string") return inner;
  }
  return null;
}

export function PipelineClient() {
  const [data, setData] = useState<BoardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [bulkStage, setBulkStage] = useState("");
  const [bulkCampaign, setBulkCampaign] = useState("");
  const [bulkBusy, setBulkBusy] = useState(false);
  const [campaigns, setCampaigns] = useState<CampaignOption[]>([]);
  const [drawerId, setDrawerId] = useState<string | null>(null);
  const [drawerLead, setDrawerLead] = useState<DrawerLead | null>(null);
  const [drawerStage, setDrawerStage] = useState<PipelineStage | "">("");
  const [dragOver, setDragOver] = useState<PipelineStage | null>(null);
  const inFlightRef = useRef(false);
  const dragGuardRef = useRef(false);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/pipeline", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setData((await res.json()) as BoardData);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    async function initialLoad() {
      await refresh();
    }
    void initialLoad();
    const timer = setInterval(() => {
      if (inFlightRef.current) return;
      async function poll() {
        await refresh();
      }
      void poll();
    }, 5000);
    return () => clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    let cancelled = false;
    async function loadCampaigns() {
      try {
        const res = await fetch("/api/campaigns", { cache: "no-store" });
        if (!res.ok) return;
        const body = (await res.json()) as { campaigns: CampaignOption[] };
        if (!cancelled) setCampaigns(body.campaigns);
      } catch (err) {
        console.error("failed to load campaigns for bulk add", err);
      }
    }
    void loadCampaigns();
    return () => {
      cancelled = true;
    };
  }, []);

  const grouped = useMemo(() => {
    const map = new Map<PipelineStage, BoardLead[]>();
    for (const stage of STAGES) map.set(stage, []);
    for (const lead of data?.leads ?? []) map.get(lead.stage)?.push(lead);
    return map;
  }, [data]);

  async function applyMove(leadIds: string[], toStage: PipelineStage): Promise<boolean> {
    if (!data || leadIds.length === 0) return false;
    if (leadIds.length > 100) {
      setActionError("Select at most 100 leads at a time");
      return false;
    }
    const idSet = new Set(leadIds);
    const affected = data.leads.filter((l) => idSet.has(l.id) && l.stage !== toStage);
    if (affected.length === 0) return true;

    const counts = { ...data.counts };
    counts[toStage] += affected.length;
    for (const lead of affected) counts[lead.stage] -= 1;
    const snapshot = data;
    setData({
      counts,
      leads: data.leads.map((l) => (idSet.has(l.id) && l.stage !== toStage ? { ...l, stage: toStage } : l)),
    });

    inFlightRef.current = true;
    const result = await moveLeadStage(leadIds, toStage);
    inFlightRef.current = false;
    if (!result.ok) {
      // Roll back the optimistic move so a failed action never leaves the board lying.
      setData(snapshot);
      setActionError(result.error);
      return false;
    }
    setActionError(null);
    await refresh();
    return true;
  }

  async function openDrawer(leadId: string) {
    setDrawerId(leadId);
    setDrawerLead(null);
    setDrawerStage("");
    try {
      const res = await fetch(`/api/leads/${leadId}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { lead: DrawerLead };
      setDrawerLead(body.lead);
      setDrawerStage(body.lead.stage);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
      setDrawerId(null);
    }
  }

  function closeDrawer() {
    setDrawerId(null);
    setDrawerLead(null);
    setDrawerStage("");
  }

  function toggleSelect(leadId: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(leadId)) next.delete(leadId);
      else next.add(leadId);
      return next;
    });
  }

  async function bulkMove() {
    if (!bulkStage) return;
    const ids = [...selected];
    const ok = await applyMove(ids, bulkStage as PipelineStage);
    if (ok) {
      setSelected(new Set());
      setBulkStage("");
      setFlash(`Moved ${ids.length} lead${ids.length === 1 ? "" : "s"} to ${bulkStage}`);
    }
  }

  async function bulkAddToCampaign() {
    if (!bulkCampaign) return;
    const ids = [...selected];
    if (ids.length > 100) {
      setActionError("Select at most 100 leads at a time");
      return;
    }
    setBulkBusy(true);
    try {
      const res = await fetch(`/api/campaigns/${bulkCampaign}/drafts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leadIds: ids }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? `HTTP ${res.status}`);
      }
      setActionError(null);
      setFlash(`Added ${ids.length} lead${ids.length === 1 ? "" : "s"} to campaign`);
      setSelected(new Set());
      setBulkCampaign("");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBulkBusy(false);
    }
  }

  if (error && data === null) {
    return <p className="error-box">Failed to load pipeline: {error}</p>;
  }
  if (data === null) {
    return <p className="text-sm text-ink-3">Loading…</p>;
  }
  if (data.leads.length === 0) {
    return <p className="text-sm text-ink-3">No leads yet — run a scrape job from Sources.</p>;
  }

  return (
    <div className="space-y-4">
      {actionError ? (
        <p data-testid="action-error" className="error-box">
          {actionError}
        </p>
      ) : null}
      {flash ? (
        <p
          data-testid="flash"
          className="rounded-md border border-[rgba(61,220,151,0.35)] bg-[rgba(61,220,151,0.1)] px-4 py-2 text-sm text-ok"
        >
          {flash}
        </p>
      ) : null}

      {selected.size > 0 ? (
        <div
          data-testid="bulk-bar"
          className="flex flex-wrap items-center gap-3 rounded-lg border border-[rgba(255,169,46,0.35)] bg-[rgba(255,169,46,0.08)] px-4 py-3"
        >
          <span className="text-sm font-medium text-ink">{selected.size} selected</span>
          <select
            data-testid="bulk-move-select"
            value={bulkStage}
            onChange={(e) => setBulkStage(e.target.value)}
            className="field"
          >
            <option value="">Move to stage…</option>
            {STAGES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <button
            data-testid="bulk-move-apply"
            disabled={!bulkStage}
            onClick={() => void bulkMove()}
            className="btn btn-primary"
          >
            Move
          </button>
          <select
            data-testid="bulk-campaign-select"
            value={bulkCampaign}
            onChange={(e) => setBulkCampaign(e.target.value)}
            className="field"
          >
            <option value="">Add to campaign…</option>
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <button
            data-testid="bulk-add-apply"
            disabled={!bulkCampaign || bulkBusy}
            onClick={() => void bulkAddToCampaign()}
            className="btn btn-secondary"
          >
            {bulkBusy ? "Adding…" : "Add"}
          </button>
          <button data-testid="bulk-clear" onClick={() => setSelected(new Set())} className="btn btn-ghost">
            Clear
          </button>
        </div>
      ) : null}

      <div
        data-testid="pipeline-board"
        className="flex gap-3 overflow-x-auto rounded-lg border border-border bg-surface-1 p-4"
      >
        {STAGES.map((stage) => {
          const leads = grouped.get(stage) ?? [];
          return (
            <div
              key={stage}
              data-testid={`col-${stage}`}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                setDragOver(stage);
              }}
              onDragLeave={() => setDragOver((cur) => (cur === stage ? null : cur))}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(null);
                dragGuardRef.current = false;
                const id = e.dataTransfer.getData("text/plain");
                if (id) void applyMove([id], stage);
              }}
              className={`flex w-60 shrink-0 flex-col rounded-lg border bg-surface-2 ${
                dragOver === stage
                  ? "border-solar ring-2 ring-[rgba(255,169,46,0.35)]"
                  : "border-border"
              }`}
            >
              <div className="flex items-center justify-between border-b border-border px-3 py-2">
                <span className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-2">
                  {stage}
                </span>
                <span data-testid={`count-${stage}`} className="chip chip-neutral">
                  {data.counts[stage]}
                </span>
              </div>
              <div className="flex min-h-32 flex-1 flex-col gap-2 p-2">
                {leads.length === 0 ? (
                  <p data-testid={`empty-${stage}`} className="px-1 py-2 text-center text-xs text-ink-3">
                    No leads
                  </p>
                ) : (
                  leads.map((lead) => (
                    <div
                      key={lead.id}
                      data-testid={`card-${lead.id}`}
                      draggable
                      onDragStart={(e) => {
                        dragGuardRef.current = true;
                        e.dataTransfer.setData("text/plain", lead.id);
                        e.dataTransfer.effectAllowed = "move";
                      }}
                      onDragEnd={() => {
                        setDragOver(null);
                        // Click (if any) fires right after dragend; clear the guard on the next tick so it still absorbs it.
                        setTimeout(() => {
                          dragGuardRef.current = false;
                        }, 0);
                      }}
                      onClick={() => {
                        if (dragGuardRef.current) return;
                        void openDrawer(lead.id);
                      }}
                      className="cursor-grab rounded-md border border-border bg-surface-3 p-2.5 transition hover:border-[rgba(255,169,46,0.5)] hover:shadow active:cursor-grabbing"
                    >
                      <div className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          data-testid={`select-${lead.id}`}
                          checked={selected.has(lead.id)}
                          onChange={() => toggleSelect(lead.id)}
                          onClick={(e) => e.stopPropagation()}
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-solar"
                          aria-label={`Select ${lead.name}`}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium text-ink">{lead.name}</div>
                          <div className="truncate text-xs text-ink-3">
                            {[lead.title, lead.company?.name].filter(Boolean).join(" · ") || "—"}
                          </div>
                        </div>
                        {lead.score !== null ? (
                          <span className="chip chip-violet shrink-0">{lead.score}</span>
                        ) : null}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>

      {drawerId ? (
        <div data-testid="lead-drawer" className="fixed inset-0 z-40 flex justify-end">
          <div className="absolute inset-0 bg-black/60" onClick={closeDrawer} aria-hidden="true" />
          <aside className="relative flex h-full w-96 flex-col overflow-y-auto border-l border-border bg-surface-1 p-5 shadow-2xl">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="truncate text-lg font-semibold text-ink">
                  {drawerLead?.name ?? "Lead"}
                </div>
                {drawerLead ? (
                  <div className="mt-0.5 truncate text-sm text-ink-3">
                    {[drawerLead.title, drawerLead.company?.name].filter(Boolean).join(" · ") || "—"}
                  </div>
                ) : null}
              </div>
              <button data-testid="drawer-close" onClick={closeDrawer} className="btn btn-secondary">
                Close
              </button>
            </div>

            {drawerLead ? (
              <div className="space-y-4">
                <dl className="space-y-2 text-sm">
                  <div className="flex justify-between gap-3">
                    <dt className="text-ink-3">Email</dt>
                    <dd className="truncate text-right text-ink">
                      {drawerLead.email ?? "—"}
                      <span className="ml-1 text-xs text-ink-3">({drawerLead.emailConfidence})</span>
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-ink-3">Stage</dt>
                    <dd>
                      <span data-testid="drawer-stage" className={`chip ${STAGE_STYLES[drawerLead.stage]}`}>
                        {drawerLead.stage}
                      </span>
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-ink-3">Score</dt>
                    <dd className="num text-right text-ink">{drawerLead.score ?? "—"}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-ink-3">Updated</dt>
                    <dd className="num text-right text-ink">
                      {new Date(drawerLead.updatedAt).toLocaleDateString()}
                    </dd>
                  </div>
                </dl>

                {rationaleText(drawerLead.scoreRationale) ? (
                  <div>
                    <div className="micro mb-1">Score rationale</div>
                    <p className="text-sm leading-relaxed text-ink-2">
                      {rationaleText(drawerLead.scoreRationale)}
                    </p>
                  </div>
                ) : null}

                {drawerLead.notes ? (
                  <div>
                    <div className="micro mb-1">Notes</div>
                    <p className="text-sm leading-relaxed text-ink-2">{drawerLead.notes}</p>
                  </div>
                ) : null}

                <div className="flex items-center gap-2 border-t border-border pt-4">
                  <select
                    data-testid="drawer-move-select"
                    value={drawerStage}
                    onChange={(e) => setDrawerStage(e.target.value as PipelineStage)}
                    className="field"
                  >
                    {STAGES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                  <button
                    data-testid="drawer-move"
                    disabled={!drawerStage || drawerStage === drawerLead.stage}
                    onClick={() => {
                      if (!drawerStage || drawerStage === drawerLead.stage) return;
                      void applyMove([drawerLead.id], drawerStage).then((ok) => {
                        if (ok) setDrawerLead({ ...drawerLead, stage: drawerStage as PipelineStage });
                      });
                    }}
                    className="btn btn-primary"
                  >
                    Move
                  </button>
                  <Link
                    data-testid="drawer-open-full"
                    href={`/leads/${drawerLead.id}`}
                    className="link ml-auto text-sm"
                  >
                    Open full page →
                  </Link>
                </div>
              </div>
            ) : (
              <p className="text-sm text-ink-3">Loading lead…</p>
            )}
          </aside>
        </div>
      ) : null}
    </div>
  );
}
