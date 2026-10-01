import { db } from "@/lib/db";

export default async function DashboardPage() {
  const [leads, companies, campaigns, replied] = await Promise.all([
    db.lead.count(),
    db.company.count(),
    db.campaign.count(),
    db.contactState.count({ where: { state: "REPLIED" } }),
  ]);

  const stats = [
    { label: "Leads", value: leads },
    { label: "Companies", value: companies },
    { label: "Campaigns", value: campaigns },
    { label: "Replies", value: replied },
  ];

  return (
    <main className="mx-auto max-w-5xl px-6 py-10">
      <h1 className="text-2xl font-semibold">Dashboard</h1>
      <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="rounded-lg border border-zinc-200 bg-white p-4">
            <div className="text-sm text-zinc-500">{s.label}</div>
            <div className="mt-1 text-3xl font-semibold tabular-nums">{s.value}</div>
          </div>
        ))}
      </div>
    </main>
  );
}
