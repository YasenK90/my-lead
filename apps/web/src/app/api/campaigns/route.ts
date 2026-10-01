import { NextResponse } from "next/server";
import { ZodError } from "zod";

import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { campaignCreateSchema } from "@/lib/campaigns-schema";
import { SCRAPE_ORCHESTRATE_QUEUE, getQueue } from "@/lib/queue";

export async function GET() {
  const campaigns = await db.campaign.findMany({
    orderBy: { createdAt: "desc" },
  });
  const grouped = await db.contactState.groupBy({
    by: ["campaignId", "state"],
    _count: { _all: true },
  });
  const counts = new Map<string, Record<string, number>>();
  for (const row of grouped) {
    const entry = counts.get(row.campaignId) ?? {};
    entry[row.state] = row._count._all;
    entry.total = (entry.total ?? 0) + row._count._all;
    counts.set(row.campaignId, entry);
  }
  return Response.json({
    campaigns: campaigns.map((c) => ({ ...c, counts: counts.get(c.id) ?? { total: 0 } })),
  });
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  let input;
  try {
    input = campaignCreateSchema.parse(body);
  } catch (err) {
    const detail = err instanceof ZodError ? err.issues[0]?.message ?? "invalid input" : "invalid input";
    return NextResponse.json({ error: detail }, { status: 422 });
  }

  const targetQuery = input.targetQuery ? input.targetQuery : null;
  const campaign = await db.campaign.create({
    data: {
      name: input.name,
      targetQuery,
      rubric: input.rubric ?? "",
      tone: input.tone ?? "professional",
      subjectTemplate: input.subjectTemplate,
      bodyTemplate: input.bodyTemplate,
      sendCapDaily: input.sendCapDaily ?? 20,
      warmup: (input.warmup ?? undefined) as Prisma.InputJsonValue | undefined,
      status: input.status ?? "DRAFT",
    },
  });

  let scrapeJobId: string | null = null;
  let scrapeError: string | null = null;
  if (targetQuery) {
    const scrapeJob = await db.scrapeJob.create({
      data: {
        adapter: "bing",
        params: { query: targetQuery } as Prisma.InputJsonValue,
      },
    });
    scrapeJobId = scrapeJob.id;
    try {
      const queue = getQueue(SCRAPE_ORCHESTRATE_QUEUE);
      try {
        await queue.add(
          "orchestrate",
          { scrapeJobId: scrapeJob.id },
          { removeOnComplete: true, removeOnFail: 100 },
        );
      } finally {
        await queue.close();
      }
    } catch (err) {
      console.error("failed to enqueue target scrape", err);
      scrapeError = "failed to enqueue target scrape";
      await db.scrapeJob.update({
        where: { id: scrapeJob.id },
        data: { status: "FAILED", error: scrapeError, finishedAt: new Date() },
      });
    }
  }

  return NextResponse.json({ campaign, scrapeJobId, scrapeError }, { status: 201 });
}
