import { LeadsClient } from "./leads-client";

export default function LeadsPage() {
  return (
    <main className="page space-y-6">
      <div className="page-header">
        <div>
          <h1 className="page-title">Leads</h1>
          <p className="page-sub">
            Leads ingested from scrape jobs, with their source records.
          </p>
        </div>
      </div>
      <LeadsClient />
    </main>
  );
}
