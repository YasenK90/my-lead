import { getSettingsMasked } from "@/lib/settings";
import { SettingsForm } from "./settings-form";

export default async function SettingsPage() {
  const initial = await getSettingsMasked();
  return (
    <main className="page">
      <div className="max-w-3xl">
        <div className="page-header">
          <h1 className="page-title">Settings</h1>
        </div>
        <SettingsForm initial={initial} />
      </div>
    </main>
  );
}
