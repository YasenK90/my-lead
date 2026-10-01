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
  DRAFT: "bg-zinc-100 text-zinc-600",
  ACTIVE: "bg-emerald-100 text-emerald-700",
  PAUSED: "bg-amber-100 text-amber-700",
  COMPLETED: "bg-sky-100 text-sky-700",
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
    return <p className="text-sm text-red-600">Failed to load campaigns: {error}</p>;
  }
  if (campaigns === null) {
    return <p className="text-sm text-zinc-500">Loading…</p>;
  }
  if (campaigns.length === 0) {
    return (
      <p className="text-sm text-zinc-500">
        No campaigns yet — create one to define targeting, copy templates, and review drafts.
      </p>
    );
  }

  return (
    <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-zinc-200 text-xs uppercase text-zinc-500">
          <tr>
            <th className="px-4 py-3">Name</th>
            <th className="px-4 py-3">Status</th>
            <th className="px-4 py-3">Target</th>
            <th className="px-4 py-3">Drafts</th>
            <th className="px-4 py-3">Approved</th>
            <th className="px-4 py-3">Sent</th>
            <th className="px-4 py-3">Cap/day</th>
            <th className="px-4 py-3" />
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100">
          {campaigns.map((c) => (
            <tr key={c.id} className="hover:bg-zinc-50">
              <td className="px-4 py-3 font-medium text-zinc-900">
                <Link href={`/campaigns/${c.id}`} className="hover:text-sky-700 hover:underline">
                  {c.name}
                </Link>
              </td>
              <td className="px-4 py-3">
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                    statusStyles[c.status] ?? "bg-zinc-100 text-zinc-600"
                  }`}
                >
                  {c.status}
                </span>
              </td>
              <td className="max-w-48 truncate px-4 py-3 text-zinc-600">{c.targetQuery ?? "—"}</td>
              <td className="px-4 py-3 text-zinc-600">{c.counts.DRAFTED ?? 0}</td>
              <td className="px-4 py-3 text-zinc-600">{c.counts.APPROVED ?? 0}</td>
              <td className="px-4 py-3 text-zinc-600">{c.counts.SENT ?? 0}</td>
              <td className="px-4 py-3 text-zinc-600">{c.sendCapDaily}</td>
              <td className="px-4 py-3 text-right">
                <button
                  type="button"
                  disabled={busyId === c.id}
                  onClick={() => void removeCampaign(c.id)}
                  className="text-xs text-red-600 hover:underline disabled:opacity-50"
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
