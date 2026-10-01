import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { ENRICH_QUEUE, getQueue } from "@/lib/queue";

type Params = { params: Promise<{ id: string }> };

export async function POST(_req: Request, { params }: Params) {
  const { id } = await params;
  const lead = await db.lead.findUnique({ where: { id }, select: { id: true } });
  if (!lead) {
    return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  }

  try {
    const queue = getQueue(ENRICH_QUEUE);
    try {
      // BullMQ silently drops an add whose jobId still exists in any state, so a
      // retained FAILED job (removeOnFail) would block retries forever.
      const existing = await queue.getJob(`enrich-${id}`);
      if (existing && ["failed", "completed"].includes(await existing.getState())) {
        await existing.remove();
      }
      await queue.add(
        "enrich",
        { leadId: id },
        { jobId: `enrich-${id}`, removeOnComplete: true, removeOnFail: 100 },
      );
    } finally {
      await queue.close();
    }
  } catch (err) {
    console.error("failed to enqueue enrich", err);
    return NextResponse.json({ error: "Failed to enqueue enrich job" }, { status: 503 });
  }

  return NextResponse.json({ status: "queued" }, { status: 202 });
}
