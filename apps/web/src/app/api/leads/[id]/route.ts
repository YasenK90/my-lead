import { NextResponse } from "next/server";

import { db } from "@/lib/db";

type Params = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Params) {
  const { id } = await params;
  const lead = await db.lead.findUnique({
    where: { id },
    include: {
      company: true,
      sourceRecords: { orderBy: { createdAt: "asc" } },
      research: { orderBy: { createdAt: "desc" } },
    },
  });
  if (!lead) {
    return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  }
  const aiRuns = await db.aiRun.findMany({
    where: { entityType: "Lead", entityId: id },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  const contactStates = await db.contactState.findMany({
    where: { leadId: id },
    include: {
      messages: true,
      campaign: { select: { name: true } },
    },
  });
  const messages = contactStates
    .flatMap((cs) =>
      cs.messages.map((m) => ({
        id: m.id,
        direction: m.direction,
        status: m.status,
        classification: m.classification,
        subject: m.subject,
        body: m.body,
        fromAddress: m.fromAddress,
        toAddress: m.toAddress,
        sentAt: m.sentAt,
        receivedAt: m.receivedAt,
        error: m.error,
        campaignName: cs.campaign.name,
        at: (m.sentAt ?? m.receivedAt ?? m.createdAt).toISOString(),
      })),
    )
    .sort((a, b) => a.at.localeCompare(b.at));
  return NextResponse.json({ lead, aiRuns, messages });
}
