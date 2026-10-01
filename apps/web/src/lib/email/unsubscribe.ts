import { createHmac, timingSafeEqual } from "node:crypto";

export const UNSUBSCRIBE_TTL_DAYS = 90;

function signature(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

/** Lead-scoped, expiring unsubscribe token: base64url({i: leadId, e: expiry})
 * + "." + HMAC-SHA256(payload, secret). Stateless so links survive restarts. */
export function signUnsubscribeToken(
  leadId: string,
  secret: string,
  now: number = Date.now(),
): string {
  if (!secret) throw new Error("unsubscribe secret is required");
  if (!leadId) throw new Error("leadId is required");
  const payload = Buffer.from(
    JSON.stringify({ i: leadId, e: now + UNSUBSCRIBE_TTL_DAYS * 86_400_000 }),
    "utf8",
  ).toString("base64url");
  return `${payload}.${signature(payload, secret)}`;
}

/** Returns the leadId only for a correctly signed, unexpired token;
 * tampered payloads/signatures and expired tokens yield null. */
export function verifyUnsubscribeToken(
  token: string,
  secret: string,
  now: number = Date.now(),
): string | null {
  if (!token || !secret) return null;
  const dot = token.indexOf(".");
  if (dot <= 0 || dot >= token.length - 1) return null;

  const payload = token.slice(0, dot);
  const provided = Buffer.from(token.slice(dot + 1));
  const expected = Buffer.from(signature(payload, secret));
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      i?: unknown;
      e?: unknown;
    };
    if (typeof parsed.i !== "string" || parsed.i.length === 0) return null;
    if (typeof parsed.e !== "number" || parsed.e <= now) return null;
    return parsed.i;
  } catch {
    return null;
  }
}
