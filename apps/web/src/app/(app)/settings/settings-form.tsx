"use client";

import { useState } from "react";
import {
  PROVIDERS,
  TASKS,
  type SettingsKey,
  type SettingsPayload,
} from "@/lib/settings-schema";

type SaveState = { kind: "idle" | "saving" | "saved" | "error"; message?: string };
type TestState = { kind: "idle" | "testing" | "done"; message?: string; ok?: boolean };

const input =
  "rounded-md border border-zinc-300 px-3 py-2 text-base text-zinc-900 focus:border-zinc-500 focus:outline-none";
const label = "flex flex-col gap-1 text-sm font-medium text-zinc-700";
const section = "rounded-lg border border-zinc-200 bg-white p-5 space-y-4";
const sectionTitle = "text-base font-semibold text-zinc-900";

function Field({
  name,
  value,
  onChange,
  type = "text",
  placeholder,
}: {
  name: string;
  value: string | number;
  onChange: (v: string) => void;
  type?: string;
  placeholder?: string;
}) {
  return (
    <label className={label}>
      {name}
      <input
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={input}
      />
    </label>
  );
}

export function SettingsForm({ initial }: { initial: SettingsPayload }) {
  const [form, setForm] = useState<SettingsPayload>(initial);
  const [save, setSave] = useState<SaveState>({ kind: "idle" });
  const [smtpTest, setSmtpTest] = useState<TestState>({ kind: "idle" });
  const [imapTest, setImapTest] = useState<TestState>({ kind: "idle" });

  function patch<K extends SettingsKey>(key: K, next: Partial<SettingsPayload[K]>) {
    setForm((f) => ({
      ...f,
      [key]: { ...(f[key] as object), ...(next as object) } as SettingsPayload[K],
    }));
    setSave({ kind: "idle" });
  }

  async function onSave(e: React.FormEvent) {
    e.preventDefault();
    setSave({ kind: "saving" });
    const res = await fetch("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    if (res.ok) {
      const saved = (await res.json()) as SettingsPayload;
      setForm(saved);
      setSave({ kind: "saved", message: "Settings saved" });
    } else {
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      setSave({ kind: "error", message: data?.error ?? "Save failed" });
    }
  }

  async function runTest(kind: "smtp" | "imap") {
    const set = kind === "smtp" ? setSmtpTest : setImapTest;
    set({ kind: "testing" });
    const cfg = kind === "smtp" ? form.smtp : form.imap;
    const res = await fetch("/api/settings/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, overrides: cfg }),
    });
    const data = (await res.json().catch(() => null)) as
      | { ok?: boolean; message?: string; error?: string; folders?: number }
      | null;
    set({
      kind: "done",
      ok: Boolean(data?.ok),
      message: data?.ok
        ? (data.message ?? "OK")
        : (data?.error ?? "Connection failed"),
    });
  }

  return (
    <form onSubmit={onSave} className="flex flex-col gap-5">
      <section className={section}>
        <h2 className={sectionTitle}>AI providers</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {PROVIDERS.map((p) => (
            <Field
              key={p}
              name={`${p} API key`}
              type="password"
              placeholder="not set"
              value={form["ai.providerKeys"][p]}
              onChange={(v) => patch("ai.providerKeys", { [p]: v })}
            />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {TASKS.map((task) => (
            <div key={task} className="flex items-end gap-2">
              <label className={`${label} flex-1`}>
                {task} provider
                <select
                  value={form["ai.taskModels"][task].provider}
                  onChange={(e) =>
                    patch("ai.taskModels", {
                      [task]: {
                        ...form["ai.taskModels"][task],
                        provider: e.target.value as (typeof PROVIDERS)[number],
                      },
                    })
                  }
                  className={input}
                >
                  {PROVIDERS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </label>
              <label className={`${label} flex-1`}>
                model
                <input
                  value={form["ai.taskModels"][task].model}
                  onChange={(e) =>
                    patch("ai.taskModels", {
                      [task]: { ...form["ai.taskModels"][task], model: e.target.value },
                    })
                  }
                  className={input}
                />
              </label>
            </div>
          ))}
        </div>
        <div className="max-w-40">
          <Field
            name="AI budget / day (USD)"
            type="number"
            value={form["ai.budgetDailyUsd"]}
            onChange={(v) => patch("ai.budgetDailyUsd", Number(v))}
          />
        </div>
      </section>

      <section className={section}>
        <div className="flex items-center justify-between">
          <h2 className={sectionTitle}>SMTP (outbound)</h2>
          <button
            type="button"
            onClick={() => runTest("smtp")}
            disabled={smtpTest.kind === "testing"}
            className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
          >
            {smtpTest.kind === "testing" ? "Testing…" : "Test SMTP"}
          </button>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field
            name="Host"
            placeholder="smtp.example.com"
            value={form.smtp.host}
            onChange={(v) => patch("smtp", { host: v })}
          />
          <Field
            name="Port"
            type="number"
            value={form.smtp.port}
            onChange={(v) => patch("smtp", { port: Number(v) })}
          />
          <Field name="User" value={form.smtp.user} onChange={(v) => patch("smtp", { user: v })} />
          <Field
            name="Password"
            type="password"
            placeholder="not set"
            value={form.smtp.pass}
            onChange={(v) => patch("smtp", { pass: v })}
          />
          <Field
            name="From address"
            placeholder="you@example.com"
            value={form.smtp.from}
            onChange={(v) => patch("smtp", { from: v })}
          />
        </div>
        {smtpTest.kind === "done" && (
          <p className={`text-sm ${smtpTest.ok ? "text-emerald-600" : "text-red-600"}`}>
            {smtpTest.message}
          </p>
        )}
      </section>

      <section className={section}>
        <div className="flex items-center justify-between">
          <h2 className={sectionTitle}>IMAP (reply inbox)</h2>
          <button
            type="button"
            onClick={() => runTest("imap")}
            disabled={imapTest.kind === "testing"}
            className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
          >
            {imapTest.kind === "testing" ? "Testing…" : "Test IMAP"}
          </button>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field
            name="Host"
            placeholder="imap.example.com"
            value={form.imap.host}
            onChange={(v) => patch("imap", { host: v })}
          />
          <Field
            name="Port"
            type="number"
            value={form.imap.port}
            onChange={(v) => patch("imap", { port: Number(v) })}
          />
          <Field name="User" value={form.imap.user} onChange={(v) => patch("imap", { user: v })} />
          <Field
            name="Password"
            type="password"
            placeholder="not set"
            value={form.imap.pass}
            onChange={(v) => patch("imap", { pass: v })}
          />
        </div>
        {imapTest.kind === "done" && (
          <p className={`text-sm ${imapTest.ok ? "text-emerald-600" : "text-red-600"}`}>
            {imapTest.message}
          </p>
        )}
      </section>

      <section className={section}>
        <h2 className={sectionTitle}>Sending policy</h2>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <Field
            name="Daily send cap"
            type="number"
            value={form.sending.sendCapDaily}
            onChange={(v) => patch("sending", { sendCapDaily: Number(v) })}
          />
          <Field
            name="Warmup days"
            type="number"
            value={form.sending.warmupDays}
            onChange={(v) => patch("sending", { warmupDays: Number(v) })}
          />
          <Field
            name="Business hours start"
            type="number"
            value={form.sending.businessHoursStart}
            onChange={(v) => patch("sending", { businessHoursStart: Number(v) })}
          />
          <Field
            name="Business hours end"
            type="number"
            value={form.sending.businessHoursEnd}
            onChange={(v) => patch("sending", { businessHoursEnd: Number(v) })}
          />
          <Field
            name="Min interval (sec)"
            type="number"
            value={form.sending.minIntervalSec}
            onChange={(v) => patch("sending", { minIntervalSec: Number(v) })}
          />
          <Field
            name="Max interval (sec)"
            type="number"
            value={form.sending.maxIntervalSec}
            onChange={(v) => patch("sending", { maxIntervalSec: Number(v) })}
          />
        </div>
      </section>

      <section className={section}>
        <h2 className={sectionTitle}>Footer &amp; unsubscribe</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field
            name="Sender name"
            value={form.footer.name}
            onChange={(v) => patch("footer", { name: v })}
          />
          <Field
            name="Unsubscribe base URL"
            placeholder="https://app.example.com"
            value={form.footer.unsubscribeBaseUrl}
            onChange={(v) => patch("footer", { unsubscribeBaseUrl: v })}
          />
        </div>
        <Field
          name="Physical address (CAN-SPAM)"
          value={form.footer.address}
          onChange={(v) => patch("footer", { address: v })}
        />
      </section>

      <div className="flex items-center gap-4">
        <button
          type="submit"
          disabled={save.kind === "saving"}
          className="rounded-md bg-zinc-900 px-5 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50"
        >
          {save.kind === "saving" ? "Saving…" : "Save settings"}
        </button>
        {save.kind === "saved" && <p className="text-sm text-emerald-600">{save.message}</p>}
        {save.kind === "error" && <p className="text-sm text-red-600">{save.message}</p>}
      </div>
    </form>
  );
}
