import { AnalyticsClient } from "./analytics-client";

export default function AnalyticsPage() {
  return (
    <main className="page">
      <div className="page-header">
        <h1 className="page-title">Analytics</h1>
      </div>
      <AnalyticsClient />
    </main>
  );
}
