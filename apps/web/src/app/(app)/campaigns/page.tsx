import Link from "next/link";

import { CampaignsClient } from "./campaigns-client";

export default function CampaignsPage() {
  return (
    <main className="mx-auto max-w-5xl space-y-6 px-6 py-8">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold text-zinc-900">Campaigns</h1>
        <Link
          href="/campaigns/new"
          className="rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-zinc-700"
        >
          New campaign
        </Link>
      </div>
      <CampaignsClient />
    </main>
  );
}
