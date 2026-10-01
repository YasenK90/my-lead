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
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-8">
      <div>
        <h1 className="text-xl font-semibold text-zinc-900">New campaign</h1>
        <p className="mt-1 text-sm text-zinc-500">
          Define targeting, copy templates, and send limits. Drafts are reviewed before anything is
          scheduled.
        </p>
      </div>
      <div className="rounded-lg border border-zinc-200 bg-white p-6">
        <CampaignForm initial={CAMPAIGN_FORM_DEFAULTS} submitLabel="Create campaign" onSubmit={create} />
      </div>
    </main>
  );
}
