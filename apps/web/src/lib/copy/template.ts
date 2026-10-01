import type { Company, Lead } from "@/generated/prisma/client";
import type { SettingsPayload } from "@/lib/settings-schema";

/** Send-time tokens are injected by the send pipeline, so copy validation must
 * accept them and rendering must leave them literal for later replacement. */
export const RESERVED_TOKENS: readonly string[] = ["unsubscribe_url", "unsubscribe_token"];

export const TOKEN_PATTERN = /\{\{\s*([a-zA-Z][a-zA-Z0-9_]*)\s*\}\}/g;

export function buildTokenMap(
  lead: Pick<Lead, "name" | "title" | "email">,
  company: Pick<Company, "name" | "domain" | "industry" | "location" | "website"> | null,
  settings: Pick<SettingsPayload, "footer">,
): Record<string, string> {
  const parts = (lead.name ?? "").trim().split(/\s+/).filter(Boolean);
  const first = parts[0] ?? "";
  const last = parts.length > 1 ? parts[parts.length - 1] : "";
  return {
    first_name: first,
    last_name: last,
    full_name: lead.name ?? "",
    company: company?.name ?? "",
    title: lead.title ?? "",
    email: lead.email ?? "",
    domain: company?.domain ?? "",
    industry: company?.industry ?? "",
    location: company?.location ?? "",
    website: company?.website ?? "",
    sender_name: settings.footer.name,
    sender_address: settings.footer.address,
  };
}

export function extractTemplateTokens(template: string): string[] {
  const found = new Set<string>();
  for (const match of template.matchAll(TOKEN_PATTERN)) {
    const name = match[1];
    if (name) found.add(name);
  }
  return [...found];
}

export function validateTemplateTokens(
  templates: string[],
  tokens: Record<string, string>,
): string[] {
  const missing = new Set<string>();
  for (const template of templates) {
    for (const name of extractTemplateTokens(template)) {
      if (!Object.hasOwn(tokens, name) && !RESERVED_TOKENS.includes(name)) {
        missing.add(name);
      }
    }
  }
  return [...missing];
}

export function renderTemplate(template: string, tokens: Record<string, string>): string {
  return template.replace(TOKEN_PATTERN, (raw, name: string) =>
    Object.hasOwn(tokens, name) ? tokens[name] : raw,
  );
}
