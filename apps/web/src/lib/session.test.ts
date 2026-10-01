import { describe, expect, it } from "vitest";
import { verifyPassword } from "./password";
import { createSessionToken, verifySessionToken } from "./session-token";

process.env.AUTH_SECRET = "test-secret-that-is-long-enough";
process.env.AUTH_PASSWORD = "hunter2";

describe("session tokens", () => {
  it("roundtrips a valid token", async () => {
    const token = await createSessionToken();
    await expect(verifySessionToken(token)).resolves.toBe(true);
  });

  it("rejects a tampered token", async () => {
    const token = await createSessionToken();
    const middle = Math.floor(token.length / 2);
    const tampered = token.slice(0, middle) + "x" + token.slice(middle + 1);
    await expect(verifySessionToken(tampered)).rejects.toThrow();
  });

  it("rejects an empty token", async () => {
    await expect(verifySessionToken("")).rejects.toThrow();
  });
});

describe("password verification", () => {
  it("accepts the correct password", async () => {
    await expect(verifyPassword("hunter2")).resolves.toBe(true);
  });

  it("rejects a wrong password", async () => {
    await expect(verifyPassword("wrong")).resolves.toBe(false);
  });
});
