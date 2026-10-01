import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { SECRET_MASK, isEncrypted } from "@/lib/secrets";
import { getSettingsMasked, loadSettings, saveSettings } from "@/lib/settings";

const MARKER = "sk-test-roundtrip-9f8e7d6c";
const SENTINEL_KEY = "ai.providerKeys";
const SENTINEL_FIELD = "openai";

let originalRow: unknown = null;

describe("settings save -> load roundtrip", () => {
  beforeAll(async () => {
    const row = await db.setting.findUnique({ where: { key: SENTINEL_KEY } });
    originalRow = row?.value ?? null;
  });

  afterAll(async () => {
    await db.setting.upsert({
      where: { key: SENTINEL_KEY },
      update: { value: (originalRow ?? { openai: "", anthropic: "", google: "" }) as never },
      create: { key: SENTINEL_KEY, value: (originalRow ?? { openai: "", anthropic: "", google: "" }) as never },
    });
  });

  it("persists a secret encrypted, returns it masked, loads it decrypted", async () => {
    await saveSettings({ [SENTINEL_KEY]: { ...({ openai: "", anthropic: "", google: "" }), [SENTINEL_FIELD]: MARKER } });

    const row = await db.setting.findUnique({ where: { key: SENTINEL_KEY } });
    const stored = (row?.value as Record<string, string>)[SENTINEL_FIELD];
    expect(isEncrypted(stored)).toBe(true);
    expect(stored).not.toContain(MARKER);

    const masked = await getSettingsMasked();
    expect(masked[SENTINEL_KEY][SENTINEL_FIELD]).toBe(SECRET_MASK);
    expect(JSON.stringify(masked)).not.toContain(MARKER);

    const loaded = await loadSettings();
    expect(loaded[SENTINEL_KEY][SENTINEL_FIELD]).toBe(MARKER);
  });

  it("SECRET_MASK keeps the stored secret, empty string clears it", async () => {
    await saveSettings({ [SENTINEL_KEY]: { openai: SECRET_MASK, anthropic: "", google: "" } });
    let loaded = await loadSettings();
    expect(loaded[SENTINEL_KEY][SENTINEL_FIELD]).toBe(MARKER);

    await saveSettings({ [SENTINEL_KEY]: { openai: "", anthropic: "", google: "" } });
    loaded = await loadSettings();
    expect(loaded[SENTINEL_KEY][SENTINEL_FIELD]).toBe("");
    expect((await getSettingsMasked())[SENTINEL_KEY][SENTINEL_FIELD]).toBe("");
  });

  it("rejects invalid values with a typed validation error", async () => {
    await expect(
      saveSettings({ smtp: { host: "x", port: 99999, user: "", pass: "", from: "" } }),
    ).rejects.toMatchObject({ name: "SettingsValidationError" });
  });

  it("round-trips scalar settings without collapsing them to an object", async () => {
    const budgetKey = "ai.budgetDailyUsd";
    const original = (await loadSettings())[budgetKey];
    try {
      await saveSettings({ "ai.budgetDailyUsd": 7 });
      const row = await db.setting.findUnique({ where: { key: budgetKey } });
      expect(row?.value).toBe(7);
      expect((await loadSettings())[budgetKey]).toBe(7);
      expect((await getSettingsMasked())[budgetKey]).toBe(7);
    } finally {
      await saveSettings({ [budgetKey]: original });
    }
  });

  it("treats undecryptable stored secrets as unset instead of throwing", async () => {
    const key = "smtp";
    const before = await db.setting.findUnique({ where: { key } });
    try {
      await db.setting.upsert({
        where: { key },
        update: { value: { host: "localhost", port: 1025, user: "", pass: "enc:v1:bad:bad:bad", from: "" } },
        create: { key, value: { host: "localhost", port: 1025, user: "", pass: "enc:v1:bad:bad:bad", from: "" } },
      });
      const loaded = await loadSettings();
      expect(loaded.smtp.pass).toBe("");
      const masked = await getSettingsMasked();
      expect(masked.smtp.pass).toBe("");
    } finally {
      await db.setting.upsert({
        where: { key },
        update: { value: (before?.value ?? { host: "", port: 1025, user: "", pass: "", from: "" }) as never },
        create: { key, value: (before?.value ?? { host: "", port: 1025, user: "", pass: "", from: "" }) as never },
      });
    }
  });
});
