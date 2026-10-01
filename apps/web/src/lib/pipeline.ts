import { z } from "zod";

import type { LeadStage } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { STAGES, type PipelineStage } from "@/lib/pipeline-stages";

export class PipelineError extends Error {
  constructor(
    public readonly code: "invalid_input",
    message: string,
  ) {
    super(message);
    this.name = "PipelineError";
  }
}

const moveSchema = z.object({
  leadIds: z.array(z.string().min(1)).min(1).max(100),
  stage: z.enum(STAGES),
});

export type MoveLeadsResult = { moved: number; stage: PipelineStage };

export type MoveLeadResult =
  | { ok: true; moved: number; stage: PipelineStage }
  | { ok: false; error: string };

/** Bulk stage transition for the pipeline board; unknown lead ids are skipped (stale board). */
export async function moveLeads(input: {
  leadIds: string[];
  stage: string;
}): Promise<MoveLeadsResult> {
  const parsed = moveSchema.safeParse(input);
  if (!parsed.success) {
    throw new PipelineError("invalid_input", parsed.error.issues[0]?.message ?? "invalid move");
  }
  const result = await db.lead.updateMany({
    where: { id: { in: parsed.data.leadIds } },
    data: { stage: parsed.data.stage },
  });
  return { moved: result.count, stage: parsed.data.stage };
}

export type BoardLead = {
  id: string;
  name: string;
  title: string | null;
  email: string | null;
  score: number | null;
  stage: PipelineStage;
  updatedAt: Date;
  company: { name: string } | null;
};

export type PipelineBoard = {
  counts: Record<PipelineStage, number>;
  leads: BoardLead[];
};

/**
 * Board payload: exactly two queries (groupBy for counts + one findMany for cards)
 * so a 500-lead board stays well under the 2s budget with no per-card lookups.
 */
export async function getPipelineBoard(): Promise<PipelineBoard> {
  const [grouped, leads] = await Promise.all([
    db.lead.groupBy({ by: ["stage"], _count: { _all: true } }),
    db.lead.findMany({
      select: {
        id: true,
        name: true,
        title: true,
        email: true,
        score: true,
        stage: true,
        updatedAt: true,
        company: { select: { name: true } },
      },
      orderBy: [{ score: { sort: "desc", nulls: "last" } }, { name: "asc" }],
    }),
  ]);

  const counts = Object.fromEntries(STAGES.map((stage) => [stage, 0])) as Record<
    PipelineStage,
    number
  >;
  for (const row of grouped) {
    counts[row.stage as LeadStage] = row._count._all;
  }
  return { counts, leads };
}
