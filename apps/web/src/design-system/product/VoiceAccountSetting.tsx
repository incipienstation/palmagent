import type { TaskAccount } from "@palmagent/shared";
import { Mic } from "lucide-react";
import { SettingsSelectRow } from "@/components/SettingsLayout";
import { SelectItem } from "@/shared/ui/select";

export function VoiceAccountSetting({ account, setAccount, accounts = [], isPending }: {
  account: string; setAccount(value: string): void; accounts?: TaskAccount[]; isPending?: boolean;
}) {
  const profiles = accounts.filter(a => a.agent === "codex");
  const selected = profiles.find(a => a.id === account);
  const missing = account !== "auto" && !selected;
  const valueLabel = selected && (selected.enabled && selected.available
    ? <><span className="hidden sm:inline">Codex · </span>{selected.name}</>
    : "Unavailable");
  return <SettingsSelectRow label="Voice input account" icon={Mic} value={account} onValueChange={setAccount}
    labelContent={<>Voice <span className="hidden sm:inline">input </span>account</>} valueLabel={valueLabel}>
    <SelectItem value="auto" description="Use the task’s Codex account or the Space’s Codex default.">Auto</SelectItem>
    {missing && <SelectItem value={account} disabled>{isPending ? "Loading…" : "Unavailable"}</SelectItem>}
    {profiles.filter(a => a.enabled && a.available || a.id === account).map(a =>
      <SelectItem key={a.id} value={a.id} disabled={!a.enabled || !a.available}>
        Codex · {a.name}{!a.enabled || !a.available ? " · Unavailable" : ""}
      </SelectItem>)}
  </SettingsSelectRow>;
}
