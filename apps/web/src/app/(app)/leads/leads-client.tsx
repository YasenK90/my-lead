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
    return <p className="error-box">Failed to load leads: {error}</p>;
  }
  if (leads === null) {
    return <p className="text-sm text-ink-2">Loading…</p>;
  }
  if (leads.length === 0) {
    return (
      <p className="text-sm text-ink-2">
        No leads yet — run a scrape job from Sources.
      </p>
    );
  }

  return (
    <div className="table-shell">
      <table className="data-table">
        <thead>
          <tr>
            <th>Name</th>
            <th>Email</th>
            <th>Company</th>
            <th>Stage</th>
            <th>Sources</th>
          </tr>
        </thead>
        <tbody>
          {leads.map((lead) => (
            <tr key={lead.id}>
              <td className="max-w-64 truncate font-medium text-ink">
                <Link href={`/leads/${lead.id}`} className="link">
                  {lead.name}
                </Link>
              </td>
              <td className="num text-ink-2">{lead.email ?? "—"}</td>
              <td className="text-ink-2">
                {lead.company ? (
                  <span>
                    {lead.company.name}
                    {lead.company.domain ? (
                      <span className="text-ink-3"> · {lead.company.domain}</span>
                    ) : null}
                  </span>
                ) : (
                  "—"
                )}
              </td>
              <td>
                <span className={`chip ${stageStyles[lead.stage] ?? "chip-neutral"}`}>
                  {lead.stage}
                </span>
              </td>
              <td>
                <span className="flex flex-wrap gap-1">
                  {lead.sourceRecords.map((s) => (
                    <span
                      key={s.id}
                      title={s.sourceUrl}
                      className="chip chip-neutral font-normal tracking-normal"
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
