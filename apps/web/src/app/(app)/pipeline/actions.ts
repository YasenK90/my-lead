"use server";

import { cookies } from "next/headers";

import { PipelineError, moveLeads, type MoveLeadResult } from "@/lib/pipeline";
import { verifySessionToken } from "@/lib/session-token";

export async function moveLeadStage(leadIds: string[], stage: string): Promise<MoveLeadResult> {
  // Auth inside the action (not just the proxy): server actions are untrusted POST entry points.
  const token = (await cookies()).get("session")?.value;
  if (!token) return { ok: false, error: "Unauthorized" };
  try {
    if (!(await verifySessionToken(token))) return { ok: false, error: "Unauthorized" };
  } catch {
    return { ok: false, error: "Unauthorized" };
  }
  try {
    const result = await moveLeads({ leadIds, stage });
    return { ok: true, moved: result.moved, stage: result.stage };
  } catch (err) {
    if (err instanceof PipelineError) return { ok: false, error: err.message };
    throw err;
  }
}
