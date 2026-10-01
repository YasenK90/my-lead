import { CampaignDetailClient } from "./campaign-detail-client";

type Params = { params: Promise<{ id: string }> };

export default async function CampaignDetailPage({ params }: Params) {
  const { id } = await params;
  return (
    <main className="page">
      <CampaignDetailClient campaignId={id} />
    </main>
  );
}
