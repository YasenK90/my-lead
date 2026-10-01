import { AnalyticsClient } from "./analytics-client";

export default function AnalyticsPage() {
  return (
    <main className="mx-auto max-w-5xl px-6 py-10">
      <h1 className="text-2xl font-semibold">Analytics</h1>
      <AnalyticsClient />
    </main>
  );
}
