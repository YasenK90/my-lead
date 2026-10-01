import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";

import { db } from "@/lib/db";
import { PipelineError, getPipelineBoard, moveLeads } from "./pipeline";
import { STAGES, type PipelineStage } from "./pipeline-stages";

const uid = randomUUID().slice(0, 8);
const createdLeadIds: string[] = [];

async function seedLead(name: string, stage: PipelineStage) {
  const lead = await db.lead.create({
    data: { name: `${name}-${uid}`, stage, email: `${name}-${uid}@example.test` },
  });
  createdLeadIds.push(lead.id);
  return lead;
}

describe("pipeline board", () => {
  it("returns every stage in counts, aggregates real rows, and matches the lead list", async () => {
    const a = await seedLead("BrdA", "DISCOVERED");
    const b = await seedLead("BrdB", "SCORED");
    const c = await seedLead("BrdC", "SCORED");

    const board = await getPipelineBoard();

    for (const stage of STAGES) {
      expect(board.counts).toHaveProperty(stage);
      expect(board.counts[stage]).toBeGreaterThanOrEqual(0);
    }
    expect(board.counts.SCORED).toBeGreaterThanOrEqual(2);
    expect(board.counts.DISCOVERED).toBeGreaterThanOrEqual(1);
    expect(Object.values(board.counts).reduce((s, n) => s + n, 0)).toBe(board.leads.length);

    const byId = new Map(board.leads.map((l) => [l.id, l]));
    expect(byId.get(a.id)?.stage).toBe("DISCOVERED");
    expect(byId.get(b.id)?.stage).toBe("SCORED");
    expect(byId.get(c.id)?.stage).toBe("SCORED");
    expect(byId.get(c.id)?.name).toContain(`BrdC-${uid}`);
  });
});

describe("moveLeads", () => {
  afterEach(async () => {
    if (createdLeadIds.length > 0) {
      await db.lead.deleteMany({ where: { id: { in: createdLeadIds.splice(0) } } });
    }
  });

  it("moves a single lead to a new stage", async () => {
    const lead = await seedLead("Move1", "DISCOVERED");
    const result = await moveLeads({ leadIds: [lead.id], stage: "READY" });
    expect(result).toEqual({ moved: 1, stage: "READY" });
    const row = await db.lead.findUnique({ where: { id: lead.id } });
    expect(row?.stage).toBe("READY");
  });

  it("moves multiple leads in one call", async () => {
    const a = await seedLead("Move2a", "DISCOVERED");
    const b = await seedLead("Move2b", "SCORED");
    const result = await moveLeads({ leadIds: [a.id, b.id], stage: "WON" });
    expect(result.moved).toBe(2);
    const rows = await db.lead.findMany({ where: { id: { in: [a.id, b.id] } } });
    expect(rows.every((r) => r.stage === "WON")).toBe(true);
  });

  it("skips unknown lead ids (stale board) and reports the real count", async () => {
    const lead = await seedLead("Move3", "DISCOVERED");
    const result = await moveLeads({ leadIds: [lead.id, "lead_does_not_exist"], stage: "LOST" });
    expect(result).toEqual({ moved: 1, stage: "LOST" });
  });

  it("rejects an invalid stage", async () => {
    const lead = await seedLead("Move4", "DISCOVERED");
    await expect(moveLeads({ leadIds: [lead.id], stage: "BOGUS" })).rejects.toMatchObject({
      name: "PipelineError",
      code: "invalid_input",
    });
    const row = await db.lead.findUnique({ where: { id: lead.id } });
    expect(row?.stage).toBe("DISCOVERED");
  });

  it("rejects an empty id list", async () => {
    await expect(moveLeads({ leadIds: [], stage: "READY" })).rejects.toBeInstanceOf(PipelineError);
  });

  it("rejects an id list over the 100 bulk cap", async () => {
    const ids = Array.from({ length: 101 }, (_, i) => `id-${i}`);
    await expect(moveLeads({ leadIds: ids, stage: "READY" })).rejects.toBeInstanceOf(PipelineError);
  });

  it("rejects blank lead ids", async () => {
    await expect(moveLeads({ leadIds: [""], stage: "READY" })).rejects.toBeInstanceOf(PipelineError);
  });
});
