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
    <main className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Dashboard</h1>
          <p className="page-sub">Operator overview across the pipeline.</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="panel relative overflow-hidden p-4">
            <div
              aria-hidden
              className="absolute inset-x-0 top-0 h-px"
              style={{
                background:
                  "linear-gradient(90deg, transparent, rgba(255,169,46,0.55), transparent)",
              }}
            />
            <div className="micro">{s.label}</div>
            <div className="num mt-2 text-3xl font-semibold text-ink">
              {s.value}
            </div>
          </div>
        ))}
      </div>
    </main>
  );
}
