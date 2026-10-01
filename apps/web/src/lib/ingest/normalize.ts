export function normalizeEmail(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  return email.length > 0 && email.includes("@") ? email : null;
}

export function normalizeName(raw: string | null | undefined): string {
  if (typeof raw !== "string") return "";
  return raw.trim().replace(/\s+/g, " ").toLowerCase();
}

export function domainFromUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== "string" || raw.length === 0) return null;
  let host: string | null = null;
  try {
    host = new URL(raw).hostname.toLowerCase();
  } catch {
    return null;
  }
  if (!host) return null;
  return host.startsWith("www.") ? host.slice(4) : host;
}

export function emailLocalPart(email: string): string {
  const at = email.indexOf("@");
  return at > 0 ? email.slice(0, at) : email;
}

export type ExistingMatches = {
  sameSourceRecord: boolean;
  emailLeadId: string | null;
  nameDomainLeadId: string | null;
};

export type MergeAction = "skip" | "attach" | "create";

export function decideMerge(matches: ExistingMatches): MergeAction {
  if (matches.sameSourceRecord) return "skip";
  if (matches.emailLeadId) return "attach";
  if (matches.nameDomainLeadId) return "attach";
  return "create";
}
