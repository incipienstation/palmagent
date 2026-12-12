import { Mic } from "lucide-react";
import { useVoicePreferences } from "../VoicePreferencesProvider";
import { useTaskAccounts } from "../hooks/useTaskAccounts";
import { SettingsSelectRow } from "./SettingsLayout";
import { SelectItem } from "./ui/select";

const optionStyle = "max-w-[var(--radix-select-trigger-width)] whitespace-normal wrap-anywhere";

export function VoiceAccountSetting() {
  const { account, setAccount } = useVoicePreferences();
  const { data, isPending } = useTaskAccounts();
  const profiles = data?.accounts.filter(a => a.agent === "codex") ?? [];
  const selected = profiles.find(a => a.id === account);
  const missing = account !== "auto" && !selected;
  const valueLabel = selected && (selected.enabled && selected.available
    ? <><span className="hidden sm:inline">Codex · </span>{selected.name}</>
    : "Unavailable");
  return <SettingsSelectRow label="Voice input account" icon={Mic} value={account} onValueChange={setAccount}
    labelContent={<>Voice <span className="hidden sm:inline">input </span>account</>} valueLabel={valueLabel}>
    <SelectItem className={optionStyle} value="auto" description="Use the task’s Codex account or the Space’s Codex default.">Auto</SelectItem>
    {missing && <SelectItem value={account} disabled>{isPending ? "Loading…" : "Unavailable"}</SelectItem>}
    {profiles.filter(a => a.enabled && a.available || a.id === account).map(a =>
      <SelectItem key={a.id} value={a.id} disabled={!a.enabled || !a.available} className={optionStyle}>
        Codex · {a.name}{!a.enabled || !a.available ? " · Unavailable" : ""}
      </SelectItem>)}
  </SettingsSelectRow>;
}
