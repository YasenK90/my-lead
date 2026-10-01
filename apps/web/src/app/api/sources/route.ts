import { NextResponse } from "next/server";
import { ZodError } from "zod";

import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { SCRAPE_ORCHESTRATE_QUEUE, getQueue } from "@/lib/queue";
import { isSourceAdapter, parseSourceParams } from "@/lib/sources-schema";

export async function GET() {
  const jobs = await db.scrapeJob.findMany({
    orderBy: { createdAt: "desc" },
    take: 25,
    select: {
      id: true,
      adapter: true,
      status: true,
      totalFound: true,
      ingested: true,
      error: true,
      createdAt: true,
      finishedAt: true,
    },
  });
  return Response.json({ jobs });
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const adapter = typeof body.adapter === "string" ? body.adapter : "";
  if (!isSourceAdapter(adapter)) {
    return NextResponse.json({ error: "Unknown adapter" }, { status: 422 });
  }

  let params: Record<string, unknown>;
  try {
    params = parseSourceParams(adapter, body.params ?? {});
  } catch (err) {
    const detail =
      err instanceof ZodError
        ? err.issues[0]?.message ?? "invalid params"
        : "invalid params";
    return NextResponse.json({ error: detail }, { status: 422 });
  }

  const job = await db.scrapeJob.create({
    data: { adapter, params: params as Prisma.InputJsonValue },
  });

  try {
    const queue = getQueue(SCRAPE_ORCHESTRATE_QUEUE);
    try {
      await queue.add(
        "orchestrate",
        { scrapeJobId: job.id },
        { removeOnComplete: true, removeOnFail: 100 },
      );
    } finally {
      await queue.close();
    }
  } catch (err) {
    console.error("failed to enqueue scrape orchestration", err);
    await db.scrapeJob.update({
      where: { id: job.id },
      data: { status: "FAILED", error: "failed to enqueue job", finishedAt: new Date() },
    });
    return NextResponse.json({ error: "Failed to enqueue job" }, { status: 503 });
  }

  return NextResponse.json({ id: job.id }, { status: 202 });
}
