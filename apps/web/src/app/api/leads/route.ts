import { db } from "@/lib/db";

export async function GET() {
  const leads = await db.lead.findMany({
    orderBy: { updatedAt: "desc" },
    take: 100,
    include: {
      company: { select: { id: true, name: true, domain: true } },
      sourceRecords: { select: { id: true, adapter: true, sourceUrl: true } },
    },
  });
  return Response.json({ leads });
}
