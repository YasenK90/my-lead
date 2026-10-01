import { getSettingsMasked } from "@/lib/settings";
import { SettingsForm } from "./settings-form";

export default async function SettingsPage() {
  const initial = await getSettingsMasked();
  return (
    <main className="mx-auto max-w-3xl px-6 py-8">
      <h1 className="mb-6 text-2xl font-semibold">Settings</h1>
      <SettingsForm initial={initial} />
    </main>
  );
}
