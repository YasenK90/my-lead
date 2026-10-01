import Link from "next/link";

import { CampaignsClient } from "./campaigns-client";

export default function CampaignsPage() {
  return (
    <main className="page">
      <div className="page-header">
        <h1 className="page-title">Campaigns</h1>
        <Link href="/campaigns/new" className="btn btn-primary">
          New campaign
        </Link>
      </div>
      <CampaignsClient />
    </main>
  );
}
