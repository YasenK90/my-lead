import { PipelineClient } from "./pipeline-client";

export default function PipelinePage() {
  return (
    <main className="mx-auto max-w-5xl space-y-6 px-6 py-8">
      <div>
        <h1 className="text-xl font-semibold text-zinc-900">Pipeline</h1>
        <p className="text-sm text-zinc-500">
          Drag leads between stages, or select multiple cards for bulk moves and campaign adds.
        </p>
      </div>
      <PipelineClient />
    </main>
  );
}
