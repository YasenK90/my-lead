"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  CampaignForm,
  type CampaignFormValues,
} from "../campaign-form";

type Campaign = {
  id: string;
  name: string;
  status: string;
  targetQuery: string | null;
  rubric: string;
  tone: string;
  subjectTemplate: string;
  bodyTemplate: string;
  sendCapDaily: number;
  warmup: unknown;
};

type LeadSummary = {
  id: string;
  name: string;
  email: string | null;
  title: string | null;
  stage: string;
  score: number | null;
  company: { name: string } | null;
};

type ContactStateRow = {
  id: string;
  state: string;
  subject: string | null;
  body: string | null;
  rejectReason: string | null;
  approvedAt: string | null;
  createdAt: string;
  lead: LeadSummary;
};

type Detail = {
  campaign: Campaign;
  contactStates: ContactStateRow[];
  availableLeads: LeadSummary[];
};

const stateStyles: Record<string, string> = {
  QUEUED: "bg-zinc-100 text-zinc-600",
  DRAFTED: "bg-sky-100 text-sky-700",
  APPROVED: "bg-emerald-100 text-emerald-700",
  SENT: "bg-amber-100 text-amber-700",
  SUPPRESSED: "bg-red-100 text-red-700",
};

const statusStyles: Record<string, string> = {
  DRAFT: "bg-zinc-100 text-zinc-600",
  ACTIVE: "bg-emerald-100 text-emerald-700",
  PAUSED: "bg-amber-100 text-amber-700",
  COMPLETED: "bg-sky-100 text-sky-700",
};

const inputClass =
  "w-full rounded-md border border-zinc-300 px-3 py-1.5 text-sm text-zinc-900 focus:border-sky-500 focus:outline-none";
const smallBtn =
  "rounded-md border border-zinc-300 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50";

export function CampaignDetailClient({ campaignId }: { campaignId: string }) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editSubject, setEditSubject] = useState("");
  const [editBody, setEditBody] = useState("");
  const [rejectNote, setRejectNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const busyRef = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`/api/campaigns/${campaignId}`, { cache: "no-store" });
      if (res.status === 404) throw new Error("Campaign not found");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const payload = (await res.json()) as Detail;
      setDetail(payload);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [campaignId]);

  useEffect(() => {
    async function initialLoad() {
      await refresh();
    }
    void initialLoad();
  }, [refresh]);

  const hasQueued = detail?.contactStates.some((cs) => cs.state === "QUEUED") ?? false;
  useEffect(() => {
    if (!hasQueued) return;
    const timer = setInterval(() => void refresh(), 2500);
    return () => clearInterval(timer);
  }, [hasQueued, refresh]);

  async function action(key: string, fn: () => Promise<void>): Promise<boolean> {
    if (busyRef.current) return false;
    busyRef.current = key;
    setBusy(key);
    setActionError(null);
    try {
      await fn();
      return true;
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      busyRef.current = null;
      setBusy(null);
    }
  }

  async function readError(res: Response): Promise<string> {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    return body?.error ?? `HTTP ${res.status}`;
  }

  function expandRow(cs: ContactStateRow) {
    if (expandedId === cs.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(cs.id);
    setEditSubject(cs.subject ?? "");
    setEditBody(cs.body ?? "");
    setRejectNote(cs.rejectReason ?? "");
  }

  async function saveCampaign(values: CampaignFormValues): Promise<void> {
    const res = await fetch(`/api/campaigns/${campaignId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    });
    if (!res.ok) throw new Error(await readError(res));
    await refresh();
  }

  const setStatus = (status: string) =>
    action(`status-${status}`, async () => {
      const res = await fetch(`/api/campaigns/${campaignId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error(await readError(res));
      await refresh();
    });

  const createDrafts = () =>
    action("drafts", async () => {
      if (selected.size === 0) return;
      const res = await fetch(`/api/campaigns/${campaignId}/drafts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leadIds: [...selected] }),
      });
      if (!res.ok) throw new Error(await readError(res));
      setSelected(new Set());
      await refresh();
    });

  const saveDraft = (id: string) =>
    action(`save-${id}`, async () => {
      const res = await fetch(`/api/contact-states/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject: editSubject, body: editBody }),
      });
      if (!res.ok) throw new Error(await readError(res));
      await refresh();
    });

  const approve = (id: string) =>
    action(`approve-${id}`, async () => {
      const res = await fetch(`/api/contact-states/${id}/approve`, { method: "POST" });
      if (!res.ok) throw new Error(await readError(res));
      await refresh();
    });

  const reject = (id: string) =>
    action(`reject-${id}`, async () => {
      const res = await fetch(`/api/contact-states/${id}/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: rejectNote }),
      });
      if (!res.ok) throw new Error(await readError(res));
      await refresh();
    });

  if (error && !detail) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 px-5 py-4">
        <p className="text-sm text-red-700">Failed to load campaign: {error}</p>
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
    return <p className="text-sm text-zinc-500">Loading campaign…</p>;
  }

  const campaign = detail.campaign;
  const formInitial: CampaignFormValues = {
    name: campaign.name,
    targetQuery: campaign.targetQuery ?? "",
    rubric: campaign.rubric,
    tone: campaign.tone,
    subjectTemplate: campaign.subjectTemplate,
    bodyTemplate: campaign.bodyTemplate,
    sendCapDaily: campaign.sendCapDaily,
    warmup:
      campaign.warmup && typeof campaign.warmup === "object" && !Array.isArray(campaign.warmup)
        ? (campaign.warmup as Record<string, unknown>)
        : null,
    status: campaign.status,
  };

  const statusActions: { label: string; status: string }[] = [];
  if (campaign.status === "DRAFT") statusActions.push({ label: "Activate", status: "ACTIVE" });
  if (campaign.status === "ACTIVE") statusActions.push({ label: "Pause", status: "PAUSED" });
  if (campaign.status === "PAUSED") statusActions.push({ label: "Resume", status: "ACTIVE" });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <Link href="/campaigns" className="text-sm text-zinc-500 hover:text-zinc-800">
            ← Back to campaigns
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-xl font-semibold text-zinc-900">{campaign.name}</h1>
            <span
              className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                statusStyles[campaign.status] ?? "bg-zinc-100 text-zinc-600"
              }`}
            >
              {campaign.status}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {statusActions.map((a) => (
            <button
              key={a.status}
              type="button"
              disabled={busy !== null}
              onClick={() => void setStatus(a.status)}
              className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
            >
              {a.label}
            </button>
          ))}
        </div>
      </div>

      {actionError ? (
        <p className="rounded-md bg-red-50 px-4 py-2 text-sm text-red-700">{actionError}</p>
      ) : null}

      <section className="rounded-lg border border-zinc-200 bg-white">
        <div className="border-b border-zinc-200 px-5 py-3">
          <h2 className="text-sm font-semibold text-zinc-900">Settings</h2>
        </div>
        <div className="p-5">
          <CampaignForm
            initial={formInitial}
            submitLabel="Save settings"
            showStatus
            onSubmit={saveCampaign}
          />
        </div>
      </section>

      <section className="rounded-lg border border-zinc-200 bg-white">
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-3">
          <h2 className="text-sm font-semibold text-zinc-900">Add leads</h2>
          <button
            type="button"
            disabled={selected.size === 0 || busy !== null}
            onClick={() => void createDrafts()}
            className="rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-700 disabled:opacity-50"
          >
            {busy === "drafts"
              ? "Queueing drafts…"
              : `Create drafts${selected.size > 0 ? ` (${selected.size})` : ""}`}
          </button>
        </div>
        <div className="p-5">
          {detail.availableLeads.length === 0 ? (
            <p className="text-sm text-zinc-500">
              No scored leads available — score leads on the Leads page first.
            </p>
          ) : (
            <ul className="max-h-72 space-y-1 overflow-y-auto">
              {detail.availableLeads.map((lead) => (
                <li key={lead.id} className="flex items-center gap-3 rounded-md px-2 py-1.5 hover:bg-zinc-50">
                  <input
                    type="checkbox"
                    checked={selected.has(lead.id)}
                    onChange={(e) => {
                      setSelected((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(lead.id);
                        else next.delete(lead.id);
                        return next;
                      });
                    }}
                    className="h-4 w-4 rounded border-zinc-300"
                  />
                  <Link href={`/leads/${lead.id}`} className="text-sm font-medium text-zinc-900 hover:text-sky-700">
                    {lead.name}
                  </Link>
                  <span className="text-xs text-zinc-500">
                    {lead.company?.name ?? "—"} · {lead.email ?? "no email"}
                    {lead.score !== null ? ` · score ${lead.score}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="rounded-lg border border-zinc-200 bg-white">
        <div className="border-b border-zinc-200 px-5 py-3">
          <h2 className="text-sm font-semibold text-zinc-900">Review queue</h2>
        </div>
        {detail.contactStates.length === 0 ? (
          <p className="px-5 py-4 text-sm text-zinc-500">
            No drafts yet — add leads above to generate personalized copy.
          </p>
        ) : (
          <div className="divide-y divide-zinc-100">
            {detail.contactStates.map((cs) => {
              const expanded = expandedId === cs.id;
              const isDrafted = cs.state === "DRAFTED";
              const canReject = cs.state === "DRAFTED" || cs.state === "APPROVED";
              return (
                <div key={cs.id}>
                  <div className="flex flex-wrap items-center gap-3 px-5 py-3">
                    <button
                      type="button"
                      onClick={() => expandRow(cs)}
                      className="min-w-40 text-left text-sm font-medium text-zinc-900 hover:text-sky-700"
                    >
                      {cs.lead.name}
                    </button>
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                        stateStyles[cs.state] ?? "bg-zinc-100 text-zinc-600"
                      }`}
                    >
                      {cs.state}
                    </span>
                    <span className="text-xs text-zinc-500">{cs.lead.email ?? "no email"}</span>
                    <span className="min-w-0 flex-1 truncate text-sm text-zinc-600">
                      {cs.subject ?? "—"}
                    </span>
                    {cs.rejectReason ? (
                      <span
                        className="max-w-56 truncate text-xs text-amber-700"
                        title={cs.rejectReason}
                      >
                        note: {cs.rejectReason}
                      </span>
                    ) : null}
                    {cs.state === "QUEUED" ? (
                      <span className="text-xs text-zinc-400">drafting…</span>
                    ) : null}
                    {cs.state === "APPROVED" && cs.approvedAt ? (
                      <span className="text-xs text-emerald-700">
                        approved {new Date(cs.approvedAt).toLocaleString()}
                      </span>
                    ) : null}
                    <span className="flex gap-2">
                      {isDrafted ? (
                        <button
                          type="button"
                          disabled={busy !== null}
                          onClick={() => void approve(cs.id)}
                          className={smallBtn}
                        >
                          {busy === `approve-${cs.id}` ? "Approving…" : "Approve"}
                        </button>
                      ) : null}
                      {canReject ? (
                        <button type="button" onClick={() => expandRow(cs)} className={smallBtn}>
                          Reject…
                        </button>
                      ) : null}
                    </span>
                  </div>
                  {expanded ? (
                    <div className="space-y-3 border-t border-zinc-100 bg-zinc-50 px-5 py-4">
                      <div className="space-y-1">
                        <label className="text-xs font-medium uppercase text-zinc-500" htmlFor={`sub-${cs.id}`}>
                          Subject
                        </label>
                        <input
                          id={`sub-${cs.id}`}
                          className={inputClass}
                          value={editSubject}
                          disabled={!isDrafted}
                          onChange={(e) => setEditSubject(e.target.value)}
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-medium uppercase text-zinc-500" htmlFor={`body-${cs.id}`}>
                          Body
                        </label>
                        <textarea
                          id={`body-${cs.id}`}
                          rows={7}
                          className={inputClass}
                          value={editBody}
                          disabled={!isDrafted}
                          onChange={(e) => setEditBody(e.target.value)}
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-medium uppercase text-zinc-500" htmlFor={`note-${cs.id}`}>
                          Rejection note
                        </label>
                        <input
                          id={`note-${cs.id}`}
                          className={inputClass}
                          value={rejectNote}
                          placeholder="why this draft needs changes"
                          onChange={(e) => setRejectNote(e.target.value)}
                        />
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={!isDrafted || busy !== null}
                          onClick={() => void saveDraft(cs.id)}
                          className={smallBtn}
                        >
                          {busy === `save-${cs.id}` ? "Saving…" : "Save draft"}
                        </button>
                        <button
                          type="button"
                          disabled={!isDrafted || busy !== null}
                          onClick={() => void approve(cs.id)}
                          className={smallBtn}
                        >
                          {busy === `approve-${cs.id}` ? "Approving…" : "Approve"}
                        </button>
                        <button
                          type="button"
                          disabled={!canReject || !rejectNote.trim() || busy !== null}
                          onClick={() => void reject(cs.id)}
                          className={smallBtn}
                        >
                          {busy === `reject-${cs.id}` ? "Rejecting…" : "Reject to draft"}
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
