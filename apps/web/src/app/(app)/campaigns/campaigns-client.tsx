"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type CampaignRow = {
  id: string;
  name: string;
  status: string;
  targetQuery: string | null;
  sendCapDaily: number;
  counts: Record<string, number>;
};

const statusStyles: Record<string, string> = {
  DRAFT: "chip-neutral",
  ACTIVE: "chip-ok",
  PAUSED: "chip-warn",
  COMPLETED: "chip-info",
};

export function CampaignsClient() {
  const [campaigns, setCampaigns] = useState<CampaignRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const res = await fetch("/api/campaigns", { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as { campaigns: CampaignRow[] };
        if (!cancelled) {
          setCampaigns(data.campaigns);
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

  async function removeCampaign(id: string) {
    if (!window.confirm("Delete this campaign and all of its drafts?")) return;
    setBusyId(id);
    try {
      const res = await fetch(`/api/campaigns/${id}`, { method: "DELETE" });
      if (!res.ok && res.status !== 204) throw new Error(`HTTP ${res.status}`);
      setCampaigns((prev) => prev?.filter((c) => c.id !== id) ?? null);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  if (error) {
    return <p className="error-box">Failed to load campaigns: {error}</p>;
  }
  if (campaigns === null) {
    return <p className="text-sm text-ink-3">Loading…</p>;
  }
  if (campaigns.length === 0) {
    return (
      <p className="text-sm text-ink-3">
        No campaigns yet — create one to define targeting, copy templates, and review drafts.
      </p>
    );
  }

  return (
    <div className="table-shell">
      <table className="data-table">
        <thead>
          <tr>
            <th>Name</th>
            <th>Status</th>
            <th>Target</th>
            <th className="text-right">Drafts</th>
            <th className="text-right">Approved</th>
            <th className="text-right">Sent</th>
            <th className="text-right">Cap/day</th>
            <th aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {campaigns.map((c) => (
            <tr key={c.id}>
              <td className="font-medium">
                <Link href={`/campaigns/${c.id}`} className="link">
                  {c.name}
                </Link>
              </td>
              <td>
                <span className={`chip ${statusStyles[c.status] ?? "chip-neutral"}`}>{c.status}</span>
              </td>
              <td className="max-w-48 truncate">{c.targetQuery ?? "—"}</td>
              <td className="num text-right">{c.counts.DRAFTED ?? 0}</td>
              <td className="num text-right">{c.counts.APPROVED ?? 0}</td>
              <td className="num text-right">{c.counts.SENT ?? 0}</td>
              <td className="num text-right">{c.sendCapDaily}</td>
              <td className="text-right">
                <button
                  type="button"
                  disabled={busyId === c.id}
                  onClick={() => void removeCampaign(c.id)}
                  className="btn btn-danger"
                >
                  Delete
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
