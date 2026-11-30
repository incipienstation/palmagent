import { useState } from "react";
import { AGENT_KINDS, AGENT_NAMES, type AgentKind, type TaskAccount, type TaskAccountChange } from "@palmagent/shared";
import { useChangeAccount, useTaskAccounts } from "../hooks/useTaskAccounts";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Switch } from "./ui/switch";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { SettingsCard, SettingsField, SettingsGroup, SettingsPanel } from "./SettingsLayout";
import { Alert } from "./ui/alert";

function AccountForm({ agent, account, close }: { agent: AgentKind; account?: TaskAccount; close(): void }) {
  const [name, setName] = useState(account?.name ?? "");
  const [directory, setDirectory] = useState("");
  const [enabled, setEnabled] = useState(account?.enabled ?? true);
  const save = useChangeAccount();
  return <form className="flex flex-col gap-2 py-2" onSubmit={event => {
    event.preventDefault();
    const edit: TaskAccountChange | undefined = account ? { action: "edit", id: account.id, name, enabled }
      : agent !== "antigravity" ? { action: "add", agent, name, directory } : undefined;
    if (edit) save.mutate(edit, { onSuccess: close });
  }}>
    <label>Account name<Input required maxLength={80} value={name} onChange={e => setName(e.target.value)} /></label>
    {account ? <SettingsField><span>Use for new tasks</span><Switch aria-label="Use for new tasks" checked={enabled} onCheckedChange={setEnabled} /></SettingsField> :
      <label>Login profile directory<Input required value={directory} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={e => setDirectory(e.target.value)} />
        <span className="text-xs text-muted-foreground">Use the directory you signed in with on this host ({agent === "codex" ? "CODEX_HOME" : "CLAUDE_CONFIG_DIR"}).</span></label>}
    {save.error && <Alert variant="destructive">{save.error.message}</Alert>}
    <div className="flex justify-end gap-2"><Button type="button" variant="ghost" disabled={save.isPending} onClick={close}>Cancel</Button><Button type="submit" disabled={save.isPending}>Save</Button></div>
  </form>;
}

export function CodingAccounts() {
  const query = useTaskAccounts();
  const [editing, setEditing] = useState<string>();
  if (query.error) return <Alert variant="destructive">{query.error.message} <Button variant="outline" onClick={() => void query.refetch()}>Retry</Button></Alert>;
  if (!query.data) return <p role="status">Loading accounts…</p>;
  const { accounts, writable } = query.data;
  return <SettingsPanel>{AGENT_KINDS.map(agent => <SettingsGroup key={agent} label={AGENT_NAMES[agent]}><SettingsCard>
    {accounts.filter(a => a.agent === agent).map(a => editing === a.id
      ? <AccountForm key={a.id} agent={agent} account={a} close={() => setEditing(undefined)} />
      : <SettingsField key={a.id}><span className="min-w-0 break-words">{a.name}{!a.enabled ? " · Disabled" : !a.available ? " · Unavailable" : ""}</span>
        {writable && <Button variant="ghost" onClick={() => setEditing(a.id)} aria-label={`Edit ${AGENT_NAMES[agent]} ${a.name}`}>Edit</Button>}</SettingsField>)}
    {writable && agent !== "antigravity" && (editing === agent ? <AccountForm key={agent} agent={agent} close={() => setEditing(undefined)} /> :
      <Button variant="ghost" onClick={() => setEditing(agent)}>Add account</Button>)}
  </SettingsCard></SettingsGroup>)}{!writable && <p className="text-sm text-muted-foreground">Enable sign-in to manage coding accounts.</p>}</SettingsPanel>;
}

export function SpaceAccounts({ repoId }: { repoId: string }) {
  const query = useTaskAccounts();
  const save = useChangeAccount();
  if (!query.data) return query.error ? <Alert variant="destructive">{query.error.message}</Alert> : null;
  const { accounts, defaults, writable } = query.data;
  return <SettingsGroup label="Default accounts">{AGENT_KINDS.map(agent => {
    const selected = defaults[repoId]?.[agent];
    return <SettingsField key={agent}><span>{AGENT_NAMES[agent]}</span>
      <Select disabled={!writable || save.isPending} value={selected ?? "unset"} onValueChange={id => save.mutate({ action: "default", repoId, agent, id: id === "unset" ? null : id })}>
        <SelectTrigger className="w-1/2" aria-label={`${AGENT_NAMES[agent]} default account`}><SelectValue /></SelectTrigger>
        <SelectContent><SelectGroup><SelectItem value="unset">Not set</SelectItem>
          {accounts.filter(a => a.agent === agent && (a.enabled && a.available || a.id === selected)).map(a =>
            <SelectItem key={a.id} value={a.id} disabled={!a.enabled || !a.available}>{a.name}{!a.enabled || !a.available ? " · Unavailable" : ""}</SelectItem>)}
        </SelectGroup></SelectContent>
      </Select>
    </SettingsField>;
  })}{save.error && <Alert variant="destructive">{save.error.message}</Alert>}</SettingsGroup>;
}
