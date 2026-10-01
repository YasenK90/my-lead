import { SourcesClient } from "./sources-client";

export default function SourcesPage() {
  return (
    <main className="mx-auto max-w-5xl space-y-6 px-6 py-8">
      <div>
        <h1 className="text-xl font-semibold text-zinc-900">Sources</h1>
        <p className="text-sm text-zinc-500">
          Launch scrape jobs against configured adapters and watch ingestion into leads.
        </p>
      </div>
      <SourcesClient />
    </main>
  );
}
