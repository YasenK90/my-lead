import { PipelineClient } from "./pipeline-client";

export default function PipelinePage() {
  return (
    <main className="page page-wide">
      <div className="page-header">
        <div>
          <h1 className="page-title">Pipeline</h1>
          <p className="page-sub">
            Drag leads between stages, or select multiple cards for bulk moves and campaign adds.
          </p>
        </div>
      </div>
      <PipelineClient />
    </main>
  );
}
