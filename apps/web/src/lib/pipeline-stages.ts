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
  DISCOVERED: "bg-zinc-100 text-zinc-600",
  ENRICHED: "bg-sky-100 text-sky-700",
  SCORED: "bg-indigo-100 text-indigo-700",
  READY: "bg-emerald-100 text-emerald-700",
  SENT: "bg-amber-100 text-amber-700",
  REPLIED: "bg-teal-100 text-teal-700",
  QUALIFIED: "bg-emerald-100 text-emerald-700",
  WON: "bg-green-100 text-green-700",
  LOST: "bg-zinc-200 text-zinc-600",
};
