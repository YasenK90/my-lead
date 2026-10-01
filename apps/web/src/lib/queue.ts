import { Queue } from "bullmq";

export function redisOptions() {
  const url = new URL(process.env.REDIS_URL ?? "redis://localhost:6379");
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    password: url.password || undefined,
    db: url.pathname && url.pathname !== "/" ? Number(url.pathname.slice(1)) : 0,
    maxRetriesPerRequest: null,
  };
}

export const SCRAPE_ORCHESTRATE_QUEUE = "scrape-orchestrate";
export const ENRICH_QUEUE = "enrich";
export const SCORE_QUEUE = "score";
export const COPY_QUEUE = "copy";
export const SEND_QUEUE = "send";

export function getQueue(name: string): Queue {
  return new Queue(name, { connection: redisOptions() });
}
