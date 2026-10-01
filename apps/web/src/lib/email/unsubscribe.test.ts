import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";

import { signUnsubscribeToken, UNSUBSCRIBE_TTL_DAYS, verifyUnsubscribeToken } from "./unsubscribe";

const SECRET = "test-secret-value";
const NOW = Date.parse("2026-06-15T10:00:00Z");

describe("unsubscribe token roundtrip", () => {
  it("verifies a freshly signed token back to the same leadId", () => {
    const token = signUnsubscribeToken("lead-123", SECRET, NOW);
    expect(verifyUnsubscribeToken(token, SECRET, NOW)).toBe("lead-123");
    expect(verifyUnsubscribeToken(token, SECRET, NOW + 1_000)).toBe("lead-123");
  });

  it("expires after 90 days", () => {
    const token = signUnsubscribeToken("lead-123", SECRET, NOW);
    const beforeExpiry = NOW + UNSUBSCRIBE_TTL_DAYS * 86_400_000 - 1_000;
    const afterExpiry = NOW + UNSUBSCRIBE_TTL_DAYS * 86_400_000;
    expect(verifyUnsubscribeToken(token, SECRET, beforeExpiry)).toBe("lead-123");
    expect(verifyUnsubscribeToken(token, SECRET, afterExpiry)).toBeNull();
  });

  it("scopes the token to exactly one lead", () => {
    const token = signUnsubscribeToken("lead-A", SECRET, NOW);
    expect(verifyUnsubscribeToken(token, SECRET, NOW)).toBe("lead-A");
    expect(verifyUnsubscribeToken(token, SECRET, NOW)).not.toBe("lead-B");
  });
});

describe("tamper rejection", () => {
  it("rejects a payload with a modified leadId", () => {
    const token = signUnsubscribeToken("lead-123", SECRET, NOW);
    const [payload, sig] = token.split(".");
    const original = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      e: number;
    };
    const tampered = Buffer.from(
      JSON.stringify({ i: "lead-victim", e: original.e }),
    ).toString("base64url");
    expect(verifyUnsubscribeToken(`${tampered}.${sig}`, SECRET, NOW)).toBeNull();
  });

  it("rejects a modified signature", () => {
    const token = signUnsubscribeToken("lead-123", SECRET, NOW);
    const [payload] = token.split(".");
    expect(verifyUnsubscribeToken(`${payload}.AAAA${token.split(".")[1].slice(4)}`, SECRET, NOW)).toBeNull();
  });

  it("rejects tokens signed with a different secret", () => {
    const token = signUnsubscribeToken("lead-123", "other-secret", NOW);
    expect(verifyUnsubscribeToken(token, SECRET, NOW)).toBeNull();
  });

  it("rejects garbage, empty, and signature-less input", () => {
    expect(verifyUnsubscribeToken("", SECRET, NOW)).toBeNull();
    expect(verifyUnsubscribeToken("not-a-token", SECRET, NOW)).toBeNull();
    expect(verifyUnsubscribeToken("payload.", SECRET, NOW)).toBeNull();
    expect(verifyUnsubscribeToken(".signature", SECRET, NOW)).toBeNull();
    expect(verifyUnsubscribeToken(tokenWithBadJson(), SECRET, NOW)).toBeNull();
    expect(verifyUnsubscribeToken("lead-123.deadbeef", SECRET, NOW)).toBeNull();
  });
});

function tokenWithBadJson(): string {
  const payload = Buffer.from("not json", "utf8").toString("base64url");
  const sig = createHmac("sha256", SECRET).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}
