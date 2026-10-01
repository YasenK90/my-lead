import { NextResponse } from "next/server";
import { ZodError } from "zod";

import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { campaignUpdateSchema } from "@/lib/campaigns-schema";

type Params = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Params) {
  const { id } = await params;
  const campaign = await db.campaign.findUnique({ where: { id } });
  if (!campaign) {
    return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
  }
  const contactStates = await db.contactState.findMany({
    where: { campaignId: id },
    include: {
      lead: {
        select: {
          id: true,
          name: true,
          email: true,
          title: true,
          stage: true,
          score: true,
          company: { select: { name: true } },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });
  const memberIds = new Set(contactStates.map((cs) => cs.leadId));
  const candidates = await db.lead.findMany({
    where: { stage: { in: ["SCORED", "READY"] } },
    select: {
      id: true,
      name: true,
      email: true,
      title: true,
      stage: true,
      score: true,
      company: { select: { name: true } },
    },
    orderBy: [{ score: "desc" }, { createdAt: "asc" }],
    take: 200,
  });
  const availableLeads = candidates.filter((l) => !memberIds.has(l.id));
  return Response.json({ campaign, contactStates, availableLeads });
}

export async function PATCH(request: Request, { params }: Params) {
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  let input;
  try {
    input = campaignUpdateSchema.parse(body);
  } catch (err) {
    const detail = err instanceof ZodError ? err.issues[0]?.message ?? "invalid input" : "invalid input";
    return NextResponse.json({ error: detail }, { status: 422 });
  }

  try {
    const campaign = await db.campaign.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.targetQuery !== undefined
          ? { targetQuery: input.targetQuery ? input.targetQuery : null }
          : {}),
        ...(input.rubric !== undefined ? { rubric: input.rubric } : {}),
        ...(input.tone !== undefined ? { tone: input.tone } : {}),
        ...(input.subjectTemplate !== undefined ? { subjectTemplate: input.subjectTemplate } : {}),
        ...(input.bodyTemplate !== undefined ? { bodyTemplate: input.bodyTemplate } : {}),
        ...(input.sendCapDaily !== undefined ? { sendCapDaily: input.sendCapDaily } : {}),
        ...(input.warmup !== undefined
          ? { warmup: (input.warmup ?? undefined) as Prisma.InputJsonValue | undefined }
          : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      },
    });
    return Response.json({ campaign });
  } catch (err) {
    if (err instanceof Error && err.message.includes("Record to update not found")) {
      return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
    }
    throw err;
  }
}

export async function DELETE(_req: Request, { params }: Params) {
  const { id } = await params;
  try {
    await db.campaign.delete({ where: { id } });
    return new Response(null, { status: 204 });
  } catch (err) {
    if (err instanceof Error && err.message.includes("Record to delete does not exist")) {
      return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
    }
    throw err;
  }
}
