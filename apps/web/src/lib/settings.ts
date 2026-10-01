import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { SECRET_MASK, decryptSecret, encryptSecret, maskSecret } from "@/lib/secrets";
import {
  SECRET_PATHS,
  SETTINGS_DEFAULTS,
  SETTING_KEYS,
  settingsSchemas,
  type SettingsKey,
  type SettingsPayload,
} from "@/lib/settings-schema";

export * from "@/lib/settings-schema";

function asRecord(value: unknown, fallback: Record<string, unknown>): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? { ...fallback, ...(value as Record<string, unknown>) }
    : { ...fallback };
}

async function readRows(): Promise<Map<string, unknown>> {
  const rows = await db.setting.findMany({ where: { key: { in: SETTING_KEYS } } });
  return new Map(rows.map((r) => [r.key, r.value]));
}

function shapeValue(
  raw: unknown,
  defaults: unknown,
  secretPaths: string[] | undefined,
  transform: (value: unknown) => unknown,
): unknown {
  if (!secretPaths) {
    return raw === undefined ? defaults : raw;
  }
  const record = { ...asRecord(raw, defaults as Record<string, unknown>) };
  for (const path of secretPaths) {
    record[path] = transform(record[path]);
  }
  return record;
}

function combine(
  rows: Map<string, unknown>,
  transform: (value: unknown) => unknown,
): SettingsPayload {
  const out = {} as Record<string, unknown>;
  for (const key of SETTING_KEYS) {
    out[key] = shapeValue(
      rows.get(key),
      SETTINGS_DEFAULTS[key],
      SECRET_PATHS[key],
      transform,
    );
  }
  return out as SettingsPayload;
}

function safeTransform(
  transform: (value: unknown) => unknown,
  fallback: string,
): (value: unknown) => unknown {
  return (value: unknown) => {
    try {
      return transform(value);
    } catch {
      // Undecryptable (AUTH_SECRET rotated or foreign row): treat as unset
      // instead of failing every settings read.
      return fallback;
    }
  };
}

/** Decrypted settings for server-side consumers (SMTP/IMAP tests, worker jobs). */
export async function loadSettings(): Promise<SettingsPayload> {
  return combine(await readRows(), safeTransform(decryptSecret, ""));
}

/** Settings safe for the browser: secret fields replaced by SECRET_MASK. */
export async function getSettingsMasked(): Promise<SettingsPayload> {
  return combine(await readRows(), safeTransform(maskSecret, ""));
}

/**
 * Partial save. Secret fields: SECRET_MASK keeps the stored value, "" clears,
 * anything else is encrypted before persisting.
 */
export async function saveSettings(
  input: Partial<Record<SettingsKey, unknown>>,
): Promise<SettingsPayload> {
  const current = await readRows();
  const updates: { key: string; value: Prisma.InputJsonValue }[] = [];

  for (const key of SETTING_KEYS) {
    if (!(key in input)) continue;
    const parsed = settingsSchemas[key].safeParse(input[key]);
    if (!parsed.success) {
      throw new SettingsValidationError(key, parsed.error.issues[0]?.message ?? "invalid");
    }
    if (typeof parsed.data !== "object" || parsed.data === null) {
      updates.push({ key, value: parsed.data as Prisma.InputJsonValue });
      continue;
    }
    const value = { ...(parsed.data as Record<string, unknown>) };
    for (const path of SECRET_PATHS[key] ?? []) {
      const next = value[path];
      if (next === SECRET_MASK) {
        value[path] = current.get(key)
          ? ((current.get(key) as Record<string, unknown>)[path] ?? "")
          : (SETTINGS_DEFAULTS[key] as Record<string, unknown>)[path];
      } else if (typeof next === "string") {
        value[path] = encryptSecret(next);
      }
    }
    updates.push({ key, value: value as Prisma.InputJsonValue });
  }

  for (const u of updates) {
    await db.setting.upsert({
      where: { key: u.key },
      update: { value: u.value },
      create: { key: u.key, value: u.value },
    });
  }

  return getSettingsMasked();
}

export class SettingsValidationError extends Error {
  constructor(
    public readonly key: string,
    message: string,
  ) {
    super(`${key}: ${message}`);
    this.name = "SettingsValidationError";
  }
}
