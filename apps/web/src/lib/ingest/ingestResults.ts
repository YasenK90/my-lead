import { createHash } from "node:crypto";

import { db } from "@/lib/db";
import { domainFromUrl, emailLocalPart, normalizeEmail } from "@/lib/ingest/normalize";

export type IngestItem = {
  externalId: string;
  sourceUrl: string;
  name: string;
  email: string | null;
  domain: string | null;
  companyName: string | null;
  raw: Record<string, unknown>;
};

export type IngestCounts = { created: number; attached: number; skipped: number };

function sha1(value: string): string {
  return createHash("sha1").update(value).digest("hex");
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function toIngestItems(
  adapter: string,
  params: Record<string, unknown>,
  results: Record<string, unknown>[],
): IngestItem[] {
  const items: IngestItem[] = [];

  if (adapter === "greenhouse" || adapter === "lever" || adapter === "ashby") {
    const boardName = asString(params.board_token ?? params.company ?? params.board_name);
    for (const r of results) {
      const url = asString(r.url);
      const title = asString(r.title);
      const externalId = asString(r.external_id);
      if (!externalId || !title) continue;
      items.push({
        externalId,
        sourceUrl: url,
        name: title,
        email: null,
        domain: null,
        companyName: boardName || null,
        raw: r,
      });
    }
    return items;
  }

  if (adapter === "bing") {
    for (const r of results) {
      const url = asString(r.url);
      const title = asString(r.title);
      const externalId = asString(r.external_id) || (url ? sha1(url) : "");
      const domain = domainFromUrl(url);
      if (!externalId || !title) continue;
      items.push({
        externalId,
        sourceUrl: url,
        name: title,
        email: null,
        domain,
        companyName: domain,
        raw: r,
      });
    }
    return items;
  }

  if (adapter === "company_crawl") {
    const domain = domainFromUrl(asString(params.url));
    const seenEmails = new Set<string>();
    for (const r of results) {
      const pageUrl = asString(r.url);
      const people = Array.isArray(r.people) ? (r.people as unknown[]) : [];
      const emails = Array.isArray(r.emails) ? (r.emails as unknown[]) : [];
      const pushPerson = (rawName: string, rawEmail: string) => {
        const email = normalizeEmail(rawEmail);
        if (!email || seenEmails.has(email)) return;
        seenEmails.add(email);
        const name = asString(rawName) || emailLocalPart(email);
        items.push({
          externalId: sha1(`${pageUrl}|${email}`),
          sourceUrl: pageUrl,
          name,
          email,
          domain,
          companyName: domain,
          raw: r,
        });
      };
      for (const person of people) {
        if (person && typeof person === "object") {
          const p = person as Record<string, unknown>;
          pushPerson(asString(p.name), asString(p.email));
        }
      }
      for (const email of emails) {
        pushPerson("", asString(email));
      }
    }
    return items;
  }

  return items;
}

async function ensureCompany(
  client: typeof db,
  item: IngestItem,
): Promise<{ id: string } | null> {
  if (item.domain) {
    const byDomain = await client.company.findUnique({ where: { domain: item.domain } });
    if (byDomain) return byDomain;
    return client.company.create({
      data: { name: item.companyName ?? item.domain, domain: item.domain },
    });
  }
  if (item.companyName) {
    const byName = await client.company.findFirst({
      where: { name: { equals: item.companyName, mode: "insensitive" } },
    });
    if (byName) return byName;
    return client.company.create({ data: { name: item.companyName } });
  }
  return null;
}

export async function ingestResults(
  adapter: string,
  params: Record<string, unknown>,
  results: Record<string, unknown>[],
  client: typeof db = db,
): Promise<IngestCounts> {
  const counts: IngestCounts = { created: 0, attached: 0, skipped: 0 };
  const items = toIngestItems(adapter, params, results);

  for (const item of items) {
    const existingSource = await client.leadSourceRecord.findUnique({
      where: { adapter_externalId: { adapter, externalId: item.externalId } },
      select: { leadId: true },
    });
    if (existingSource) {
      counts.skipped += 1;
      continue;
    }

    const company = await ensureCompany(client, item);

    let lead = item.email
      ? await client.lead.findUnique({ where: { email: item.email } })
      : null;
    if (!lead && company) {
      lead = await client.lead.findFirst({
        where: { companyId: company.id, name: { equals: item.name, mode: "insensitive" } },
      });
    }

    if (!lead) {
      const name = item.name || (item.email ? emailLocalPart(item.email) : "") || item.companyName || item.domain || "lead";
      lead = await client.lead.create({
        data: {
          name,
          email: item.email,
          emailConfidence: item.email ? "FOUND_ON_SITE" : "NOT_FOUND",
          companyId: company?.id ?? null,
        },
      });
      counts.created += 1;
    } else {
      if (!lead.companyId && company) {
        lead = await client.lead.update({ where: { id: lead.id }, data: { companyId: company.id } });
      }
      counts.attached += 1;
    }

    await client.leadSourceRecord.create({
      data: {
        leadId: lead.id,
        adapter,
        externalId: item.externalId,
        sourceUrl: item.sourceUrl,
        raw: item.raw as never,
      },
    });
  }

  return counts;
}
