"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type LeadRow = {
  id: string;
  name: string;
  email: string | null;
  stage: string;
  company: { id: string; name: string; domain: string | null } | null;
  sourceRecords: { id: string; adapter: string; sourceUrl: string }[];
  updatedAt: string;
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

export function LeadsClient() {
  const [leads, setLeads] = useState<LeadRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const res = await fetch("/api/leads", { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as { leads: LeadRow[] };
        if (!cancelled) {
          setLeads(data.leads);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      }
    }
    void load();
    const timer = setInterval(() => void load(), 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  if (error) {
    return <p className="text-sm text-red-600">Failed to load leads: {error}</p>;
  }
  if (leads === null) {
    return <p className="text-sm text-zinc-500">Loading…</p>;
  }
  if (leads.length === 0) {
    return <p className="text-sm text-zinc-500">No leads yet — run a scrape job from Sources.</p>;
  }

  return (
    <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-zinc-200 text-xs uppercase text-zinc-500">
          <tr>
            <th className="px-4 py-3">Name</th>
            <th className="px-4 py-3">Email</th>
            <th className="px-4 py-3">Company</th>
            <th className="px-4 py-3">Stage</th>
            <th className="px-4 py-3">Sources</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100">
          {leads.map((lead) => (
            <tr key={lead.id} className="hover:bg-zinc-50">
              <td className="max-w-64 truncate px-4 py-3 font-medium text-zinc-900">
                <Link href={`/leads/${lead.id}`} className="hover:text-sky-700 hover:underline">
                  {lead.name}
                </Link>
              </td>
              <td className="px-4 py-3 text-zinc-600">{lead.email ?? "—"}</td>
              <td className="px-4 py-3 text-zinc-600">
                {lead.company ? (
                  <span>
                    {lead.company.name}
                    {lead.company.domain ? (
                      <span className="text-zinc-400"> · {lead.company.domain}</span>
                    ) : null}
                  </span>
                ) : (
                  "—"
                )}
              </td>
              <td className="px-4 py-3">
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                    stageStyles[lead.stage] ?? "bg-zinc-100 text-zinc-600"
                  }`}
                >
                  {lead.stage}
                </span>
              </td>
              <td className="px-4 py-3">
                <span className="flex flex-wrap gap-1">
                  {lead.sourceRecords.map((s) => (
                    <span
                      key={s.id}
                      title={s.sourceUrl}
                      className="rounded bg-zinc-100 px-1.5 py-0.5 text-xs text-zinc-600"
                    >
                      {s.adapter}
                    </span>
                  ))}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
