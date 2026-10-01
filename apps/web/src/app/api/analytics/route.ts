import {
  getEmailStats,
  getJobOverview,
  getScrapeStats,
  getSpendByModel,
  getSpendByTask,
} from "@/lib/analytics";

export async function GET() {
  const window = { start: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) };
  const [email, spendByTask, spendByModel, scrape, jobs] = await Promise.all([
    getEmailStats(window),
    getSpendByTask(window),
    getSpendByModel(window),
    getScrapeStats(window),
    getJobOverview(),
  ]);
  return Response.json({ windowDays: 30, email, spendByTask, spendByModel, scrape, jobs });
}
