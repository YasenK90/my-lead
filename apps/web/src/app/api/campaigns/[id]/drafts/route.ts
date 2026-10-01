import { NextResponse } from "next/server";
import { z } from "zod";

import { db } from "@/lib/db";
import { COPY_QUEUE, getQueue } from "@/lib/queue";

type Params = { params: Promise<{ id: string }> };

const draftsSchema = z.object({
  leadIds: z.array(z.string().min(1)).min(1).max(100),
});

export async function POST(request: Request, { params }: Params) {
  const { id } = await params;
  const campaign = await db.campaign.findUnique({ where: { id }, select: { id: true } });
  if (!campaign) {
    return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const parsed = draftsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "leadIds required" },
      { status: 422 },
    );
  }

  const leads = await db.lead.findMany({
    where: { id: { in: parsed.data.leadIds } },
    select: { id: true },
  });
  if (leads.length !== parsed.data.leadIds.length) {
    return NextResponse.json({ error: "unknown lead id(s)" }, { status: 400 });
  }

  for (const lead of leads) {
    await db.contactState.upsert({
      where: { campaignId_leadId: { campaignId: id, leadId: lead.id } },
      create: { campaignId: id, leadId: lead.id },
      update: {},
    });
  }

  try {
    const queue = getQueue(COPY_QUEUE);
    try {
      for (const lead of leads) {
        const jobId = `copy-${id}-${lead.id}`;
        const existing = await queue.getJob(jobId);
        if (existing && ["failed", "completed"].includes(await existing.getState())) {
          await existing.remove();
        }
        await queue.add(
          "copy",
          { leadId: lead.id, campaignId: id },
          { jobId, removeOnComplete: true, removeOnFail: 100 },
        );
      }
    } finally {
      await queue.close();
    }
  } catch (err) {
    console.error("failed to enqueue copy jobs", err);
    return NextResponse.json({ error: "Failed to enqueue copy jobs" }, { status: 503 });
  }

  return NextResponse.json({ queued: leads.length }, { status: 202 });
}
