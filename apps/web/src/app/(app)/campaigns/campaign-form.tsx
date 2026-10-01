"use client";

import { useState } from "react";

export type CampaignFormValues = {
  name: string;
  targetQuery: string;
  rubric: string;
  tone: string;
  subjectTemplate: string;
  bodyTemplate: string;
  sendCapDaily: number;
  warmup: Record<string, unknown> | null;
  status: string;
};

export const CAMPAIGN_FORM_DEFAULTS: CampaignFormValues = {
  name: "",
  targetQuery: "",
  rubric: "",
  tone: "professional",
  subjectTemplate: "Quick question about {{company}}, {{first_name}}",
  bodyTemplate:
    "Hi {{first_name}},\n\nI noticed {{company}} is hiring for {{title}} roles. We help teams like yours cut sourcing time in half.\n\nWorth a short call this week?\n\nBest,\n{{sender_name}}",
  sendCapDaily: 20,
  warmup: null,
  status: "DRAFT",
};

const inputClass =
  "w-full rounded-md border border-zinc-300 px-3 py-1.5 text-sm text-zinc-900 focus:border-sky-500 focus:outline-none";
const labelClass = "block text-xs font-medium uppercase text-zinc-500";

export function CampaignForm({
  initial,
  submitLabel,
  showStatus = false,
  onSubmit,
}: {
  initial: CampaignFormValues;
  submitLabel: string;
  showStatus?: boolean;
  onSubmit: (values: CampaignFormValues) => Promise<void>;
}) {
  const [values, setValues] = useState<CampaignFormValues>(initial);
  const [warmupText, setWarmupText] = useState(
    initial.warmup ? JSON.stringify(initial.warmup, null, 2) : "",
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function set<K extends keyof CampaignFormValues>(key: K, value: CampaignFormValues[K]) {
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    let warmup: Record<string, unknown> | null = null;
    if (warmupText.trim()) {
      try {
        const parsed: unknown = JSON.parse(warmupText);
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
          throw new Error("warmup must be a JSON object");
        }
        warmup = parsed as Record<string, unknown>;
      } catch (err) {
        setError(err instanceof Error ? err.message : "warmup must be valid JSON");
        return;
      }
    }
    setBusy(true);
    try {
      await onSubmit({ ...values, warmup });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
      {error ? (
        <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1">
          <label className={labelClass} htmlFor="cf-name">
            Name
          </label>
          <input
            id="cf-name"
            className={inputClass}
            value={values.name}
            onChange={(e) => set("name", e.target.value)}
            required
          />
        </div>
        <div className="space-y-1">
          <label className={labelClass} htmlFor="cf-target">
            Target query (optional — queues a Bing scrape on create)
          </label>
          <input
            id="cf-target"
            className={inputClass}
            value={values.targetQuery}
            onChange={(e) => set("targetQuery", e.target.value)}
            placeholder='e.g. "site:boards.greenhouse.io series A sales manager"'
          />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-1">
          <label className={labelClass} htmlFor="cf-tone">
            Tone
          </label>
          <input
            id="cf-tone"
            className={inputClass}
            value={values.tone}
            onChange={(e) => set("tone", e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <label className={labelClass} htmlFor="cf-cap">
            Send cap / day
          </label>
          <input
            id="cf-cap"
            type="number"
            min={0}
            max={1000}
            className={inputClass}
            value={values.sendCapDaily}
            onChange={(e) => set("sendCapDaily", Number(e.target.value))}
          />
        </div>
        {showStatus ? (
          <div className="space-y-1">
            <label className={labelClass} htmlFor="cf-status">
              Status
            </label>
            <select
              id="cf-status"
              className={inputClass}
              value={values.status}
              onChange={(e) => set("status", e.target.value)}
            >
              {["DRAFT", "ACTIVE", "PAUSED", "COMPLETED"].map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </div>
      <div className="space-y-1">
        <label className={labelClass} htmlFor="cf-rubric">
          Rubric (who this campaign is for / what to emphasize)
        </label>
        <textarea
          id="cf-rubric"
          rows={3}
          className={inputClass}
          value={values.rubric}
          onChange={(e) => set("rubric", e.target.value)}
        />
      </div>
      <div className="space-y-1">
        <label className={labelClass} htmlFor="cf-subject">
          Subject template
        </label>
        <input
          id="cf-subject"
          className={inputClass}
          value={values.subjectTemplate}
          onChange={(e) => set("subjectTemplate", e.target.value)}
          required
        />
      </div>
      <div className="space-y-1">
        <label className={labelClass} htmlFor="cf-body">
          Body template
        </label>
        <textarea
          id="cf-body"
          rows={8}
          className={inputClass}
          value={values.bodyTemplate}
          onChange={(e) => set("bodyTemplate", e.target.value)}
          required
        />
        <p className="text-xs text-zinc-500">
          Tokens: {"{{first_name}}, {{last_name}}, {{company}}, {{title}}, {{email}}, {{domain}}, {{industry}}, {{location}}, {{website}}, {{sender_name}}, {{sender_address}}, {{unsubscribe_url}}"}
        </p>
      </div>
      <div className="space-y-1">
        <label className={labelClass} htmlFor="cf-warmup">
          Warmup settings (JSON object, optional)
        </label>
        <textarea
          id="cf-warmup"
          rows={3}
          className={inputClass}
          value={warmupText}
          onChange={(e) => setWarmupText(e.target.value)}
          placeholder={'{"days": [5, 10, 20, 30]}'}
        />
      </div>
      <button
        type="submit"
        disabled={busy}
        className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50"
      >
        {busy ? "Saving…" : submitLabel}
      </button>
    </form>
  );
}
