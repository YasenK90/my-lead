import "server-only";
import { cookies } from "next/headers";
import { createSessionToken, verifySessionToken } from "@/lib/session-token";

export { verifyPassword } from "@/lib/password";

const COOKIE_NAME = "session";
const SESSION_DAYS = 7;

export async function setSessionCookie() {
  const token = await createSessionToken();
  const store = await cookies();
  store.set(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  });
}

export async function clearSessionCookie() {
  const store = await cookies();
  store.delete(COOKIE_NAME);
}

export async function isAuthenticated() {
  const store = await cookies();
  const token = store.get(COOKIE_NAME)?.value;
  if (!token) return false;
  try {
    return await verifySessionToken(token);
  } catch {
    return false;
  }
}
