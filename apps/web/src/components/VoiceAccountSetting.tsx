import { Mic } from "lucide-react";
import { useVoicePreferences } from "../VoicePreferencesProvider";
import { useTaskAccounts } from "../hooks/useTaskAccounts";
import { SettingsSelectRow } from "./SettingsLayout";
import { SelectItem } from "./ui/select";

export function VoiceAccountSetting() {
  const { account, setAccount } = useVoicePreferences();
  const { data, isPending } = useTaskAccounts();
  const profiles = data?.accounts.filter(a => a.agent === "codex") ?? [];
  const missing = account !== "auto" && !profiles.some(a => a.id === account);
  return <SettingsSelectRow label="Voice input account" icon={Mic} value={account} onValueChange={setAccount}>
    <SelectItem value="auto" description="Use the task’s Codex account or the Space’s default Codex account.">Auto</SelectItem>
    {missing && <SelectItem value={account} disabled>{isPending ? "Loading…" : "Unavailable"}</SelectItem>}
    {profiles.filter(a => a.enabled && a.available || a.id === account).map(a =>
      <SelectItem key={a.id} value={a.id} disabled={!a.enabled || !a.available} className="wrap-anywhere">
        Codex · {a.name}{!a.enabled || !a.available ? " · Unavailable" : ""}
      </SelectItem>)}
  </SettingsSelectRow>;
}
