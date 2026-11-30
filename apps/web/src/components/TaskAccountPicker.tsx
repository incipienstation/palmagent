import { useState } from "react";
import { AGENT_KINDS, AGENT_NAMES, taskAccount, type AgentKind, type TaskAccount, type TaskAccounts } from "@palmagent/shared";
import { Check, ChevronDown } from "lucide-react";
import { Button } from "./ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group";

export function TaskAccountPicker({ settings, agent, account, repoId, selectedId, disabled, onChoose }: {
  settings?: TaskAccounts; agent: AgentKind; account?: TaskAccount; repoId: string; selectedId?: string; disabled: boolean;
  onChoose(agent: AgentKind, id?: string): void;
}) {
  const [open, setOpen] = useState(false);
  const options = settings?.accounts.filter(a => a.agent === agent && a.enabled && a.available) ?? [];
  const expectedId = selectedId ?? settings?.defaults[repoId]?.[agent];
  const missing = !account && expectedId && settings?.accounts.find(a => a.id === expectedId);
  const label = account?.name ?? (missing ? missing.name + " unavailable" : settings ? options.length ? "Choose account" : "No account" : "Loading…");
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger asChild><Button variant="ghost" disabled={disabled || !settings} aria-label={`Choose account, ${AGENT_NAMES[agent]} · ${label}`} className="min-w-0 shrink gap-1 rounded-full">
      <span>{AGENT_NAMES[agent]}</span><span aria-hidden="true" className="text-muted-foreground">·</span>
      <span className={account ? "truncate" : "truncate text-primary"}>{label}</span><ChevronDown data-icon="inline-end" />
    </Button></PopoverTrigger>
    <PopoverContent align="end" side="top" aria-label="Choose account" className="max-w-[calc(100vw-1rem)] gap-2">
      <ToggleGroup type="single" aria-label="Coding tool" value={agent} onValueChange={value => {
        const next = AGENT_KINDS.find(item => item === value);
        if (!next || !settings) return;
        onChoose(next);
        if (taskAccount(settings, next, repoId)) setOpen(false);
      }}>{AGENT_KINDS.map(a => <ToggleGroupItem key={a} value={a}>{AGENT_NAMES[a]}</ToggleGroupItem>)}</ToggleGroup>
      {missing && <p className="text-sm text-muted-foreground">{missing.name} is unavailable. Choose another account or check your settings.</p>}
      {options.map(a => <Button key={a.id} variant="ghost" className="min-w-0 justify-between" onClick={() => { onChoose(agent, a.id); setOpen(false); }}>
        <span className="truncate">{a.name}</span>{account?.id === a.id && <Check aria-label="Selected" />}
      </Button>)}
      {!options.length && <p className="text-sm text-muted-foreground">No available accounts. Check Coding accounts in Settings.</p>}
    </PopoverContent>
  </Popover>;
}
