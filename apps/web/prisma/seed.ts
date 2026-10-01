import type { Prisma } from "../src/generated/prisma/client";
import { db } from "../src/lib/db";

async function main() {
  const settings: { key: string; value: Prisma.InputJsonValue }[] = [
    { key: "ai.budgetDailyUsd", value: 5 },
    {
      key: "ai.taskModels",
      value: {
        enrich: { provider: "anthropic", model: "claude-haiku-4-5" },
        score: { provider: "anthropic", model: "claude-haiku-4-5" },
        copy: { provider: "anthropic", model: "claude-sonnet-4-6" },
        classify: { provider: "anthropic", model: "claude-haiku-4-5" },
      },
    },
    { key: "ai.providerKeys", value: { openai: "", anthropic: "", google: "" } },
    { key: "smtp", value: { host: "", port: 587, user: "", pass: "", from: "" } },
    { key: "imap", value: { host: "", port: 993, user: "", pass: "" } },
    {
      key: "sending",
      value: {
        sendCapDaily: 20,
        warmupDays: 14,
        businessHoursStart: 9,
        businessHoursEnd: 17,
        minIntervalSec: 90,
        maxIntervalSec: 300,
      },
    },
    {
      key: "footer",
      value: { name: "", address: "", unsubscribeBaseUrl: "" },
    },
  ];

  for (const s of settings) {
    await db.setting.upsert({ where: { key: s.key }, update: {}, create: s });
  }

  const demo = await db.company.upsert({
    where: { domain: "acme.test" },
    update: {},
    create: {
      name: "Acme Test Co",
      domain: "acme.test",
      industry: "software",
      location: "Berlin, Germany",
      leads: {
        create: {
          name: "Jane Doe",
          title: "Head of Growth",
          email: "jane@acme.test",
          emailConfidence: "PATTERN_GUESS",
        },
      },
    },
    include: { leads: true },
  });

  console.log(
    `seeded ${settings.length} settings, company ${demo.name} with lead ${demo.leads[0]?.name}`,
  );
}

main()
  .then(() => db.$disconnect())
  .catch(async (err) => {
    console.error(err);
    await db.$disconnect();
    process.exit(1);
  });
