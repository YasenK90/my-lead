"use client";

import { useRouter } from "next/navigation";

import { CAMPAIGN_FORM_DEFAULTS, CampaignForm, type CampaignFormValues } from "../campaign-form";

export default function NewCampaignPage() {
  const router = useRouter();

  async function create(values: CampaignFormValues) {
    const res = await fetch("/api/campaigns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    });
    const body = (await res.json().catch(() => null)) as { error?: string; campaign?: { id: string } } | null;
    if (!res.ok || !body?.campaign) {
      throw new Error(body?.error ?? `HTTP ${res.status}`);
    }
    router.push(`/campaigns/${body.campaign.id}`);
    router.refresh();
  }

  return (
    <main className="page">
      <div className="max-w-3xl space-y-6">
        <div className="page-header">
          <div>
            <h1 className="page-title">New campaign</h1>
            <p className="page-sub">
              Define targeting, copy templates, and send limits. Drafts are reviewed before anything is
              scheduled.
            </p>
          </div>
        </div>
        <div className="panel p-6">
          <CampaignForm initial={CAMPAIGN_FORM_DEFAULTS} submitLabel="Create campaign" onSubmit={create} />
        </div>
      </div>
    </main>
  );
}
