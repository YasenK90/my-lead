import { NextResponse } from "next/server";
import {
  SettingsValidationError,
  getSettingsMasked,
  saveSettings,
  type SettingsKey,
} from "@/lib/settings";

export async function GET() {
  return Response.json(await getSettingsMasked());
}

export async function PUT(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  try {
    const saved = await saveSettings(body as Partial<Record<SettingsKey, unknown>>);
    return Response.json(saved);
  } catch (err) {
    if (err instanceof SettingsValidationError) {
      return NextResponse.json({ error: err.message }, { status: 422 });
    }
    console.error("settings save failed", err);
    return NextResponse.json({ error: "Failed to save settings" }, { status: 500 });
  }
}
