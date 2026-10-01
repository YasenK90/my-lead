import { LeadDetailClient } from "./lead-detail-client";

type Params = { params: Promise<{ id: string }> };

export default async function LeadDetailPage({ params }: Params) {
  const { id } = await params;
  return (
    <main className="page space-y-6">
      <LeadDetailClient leadId={id} />
    </main>
  );
}
