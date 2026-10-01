export type RemoteJobStatus = "queued" | "running" | "done" | "failed";

export type RemoteLogEntry = { ts?: string; level: string; msg: string };

export type RemoteScrapeJob = {
  jobId: string;
  adapter: string;
  status: RemoteJobStatus;
  results: Record<string, unknown>[];
  log: RemoteLogEntry[];
  error: string | null;
};

function scraperBaseUrl(): string {
  return (process.env.SCRAPER_URL ?? "http://localhost:8100").replace(/\/$/, "");
}

async function request(path: string, init?: RequestInit): Promise<Response> {
  const url = `${scraperBaseUrl()}${path}`;
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new Error(`scraper service unreachable (${url}): ${reason}`);
  }
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`scraper ${path} returned HTTP ${res.status}: ${body.slice(0, 300)}`);
  }
  return res;
}

export async function createRemoteScrapeJob(
  adapter: string,
  params: Record<string, unknown>,
): Promise<string> {
  const res = await request("/scrape-jobs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ adapter, params }),
  });
  const body = (await res.json()) as { jobId?: string };
  if (!body.jobId) {
    throw new Error("scraper create response missing jobId");
  }
  return body.jobId;
}

export async function getRemoteScrapeJob(jobId: string): Promise<RemoteScrapeJob> {
  const res = await request(`/scrape-jobs/${encodeURIComponent(jobId)}`);
  return (await res.json()) as RemoteScrapeJob;
}

export async function fetchMarkdown(url: string): Promise<string> {
  const res = await request("/fetch-markdown", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
  });
  const body = (await res.json()) as { markdown?: string };
  if (typeof body.markdown !== "string") {
    throw new Error("fetch-markdown response missing markdown field");
  }
  return body.markdown;
}
