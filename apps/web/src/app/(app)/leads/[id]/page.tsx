import { LeadDetailClient } from "./lead-detail-client";

type Params = { params: Promise<{ id: string }> };

export default async function LeadDetailPage({ params }: Params) {
  const { id } = await params;
  return (
    <main className="mx-auto max-w-5xl space-y-6 px-6 py-8">
      <LeadDetailClient leadId={id} />
    </main>
  );
}
