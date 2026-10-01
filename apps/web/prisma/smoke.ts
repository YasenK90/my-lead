import { db } from "../src/lib/db";

async function main() {
  const lead = await db.lead.findUnique({
    where: { email: "jane@acme.test" },
    include: { company: true, sourceRecords: true },
  });

  if (!lead) {
    throw new Error("seeded lead not found");
  }
  if (lead.company?.domain !== "acme.test") {
    throw new Error("lead company mismatch");
  }

  const settings = await db.setting.count();
  if (settings < 6) {
    throw new Error(`expected >=6 settings, got ${settings}`);
  }

  console.log(
    `smoke ok: lead=${lead.name} company=${lead.company.name} settings=${settings}`,
  );
}

main()
  .then(() => db.$disconnect())
  .catch(async (err) => {
    console.error(err);
    await db.$disconnect();
    process.exit(1);
  });
