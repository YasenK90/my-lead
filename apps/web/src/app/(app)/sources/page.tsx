import { SourcesClient } from "./sources-client";

export default function SourcesPage() {
  return (
    <main className="page">
      <div className="page-header">
        <div>
          <h1 className="page-title">Sources</h1>
          <p className="page-sub">
            Launch scrape jobs against configured adapters and watch ingestion into leads.
          </p>
        </div>
      </div>
      <SourcesClient />
    </main>
  );
}
