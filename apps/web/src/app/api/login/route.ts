import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { setSessionCookie, verifyPassword } from "@/lib/auth";

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as
    | { password?: unknown }
    | null;

  if (typeof body?.password !== "string" || body.password.length === 0) {
    return NextResponse.json({ error: "Invalid credentials" }, { status: 400 });
  }

  let valid = false;
  try {
    valid = await verifyPassword(body.password);
  } catch {
    return NextResponse.json({ error: "Server configuration error" }, { status: 500 });
  }

  if (!valid) {
    return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  }

  await setSessionCookie();
  return NextResponse.json({ ok: true });
}
