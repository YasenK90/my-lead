import { LeadsClient } from "./leads-client";

export default function LeadsPage() {
  return (
    <main className="mx-auto max-w-5xl space-y-6 px-6 py-8">
      <div>
        <h1 className="text-xl font-semibold text-zinc-900">Leads</h1>
        <p className="text-sm text-zinc-500">
          Leads ingested from scrape jobs, with their source records.
        </p>
      </div>
      <LeadsClient />
    </main>
  );
}
