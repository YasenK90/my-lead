import { z } from "zod";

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
 * Board payload: a single findMany; counts derive from those exact rows so the
 * column headers can never disagree with the cards under concurrent writes.
 */
export async function getPipelineBoard(): Promise<PipelineBoard> {
  const leads = await db.lead.findMany({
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
  });

  const counts = Object.fromEntries(STAGES.map((stage) => [stage, 0])) as Record<
    PipelineStage,
    number
  >;
  for (const lead of leads) {
    counts[lead.stage] += 1;
  }
  return { counts, leads };
}
