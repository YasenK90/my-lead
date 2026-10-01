export const STAGES = [
  "DISCOVERED",
  "ENRICHED",
  "SCORED",
  "READY",
  "SENT",
  "REPLIED",
  "QUALIFIED",
  "WON",
  "LOST",
] as const;

export type PipelineStage = (typeof STAGES)[number];

export function isPipelineStage(value: unknown): value is PipelineStage {
  return typeof value === "string" && (STAGES as readonly string[]).includes(value);
}

export const STAGE_STYLES: Record<PipelineStage, string> = {
  DISCOVERED: "chip-neutral",
  ENRICHED: "chip-info",
  SCORED: "chip-violet",
  READY: "chip-ok",
  SENT: "chip-solar",
  REPLIED: "chip-ok",
  QUALIFIED: "chip-ok",
  WON: "chip-ok",
  LOST: "chip-bad",
};
