import { Fragment, useId, useRef, useState } from "react";
import { UserRound, UserRoundPlus } from "lucide-react";
import { Separator } from "./ui/separator";
import { AGENT_KINDS, AGENT_NAMES, type AgentKind, type TaskAccount, type TaskAccountChange } from "@palmagent/shared";
import { useChangeAccount, useTaskAccounts } from "../hooks/useTaskAccounts";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Switch } from "./ui/switch";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { SettingsAction, SettingsCard, SettingsField, SettingsGroup, SettingsPanel } from "./SettingsLayout";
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
    <label>Account name<Input autoFocus required maxLength={80} value={name} onChange={e => setName(e.target.value)} /></label>
    {account ? <SettingsField><span>Use for new tasks</span><Switch aria-label="Use for new tasks" checked={enabled} onCheckedChange={setEnabled} /></SettingsField> :
      <label>Login profile directory<Input required value={directory} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={e => setDirectory(e.target.value)} />
        <span className="text-xs text-muted-foreground">Use the directory you signed in with on this host ({agent === "codex" ? "CODEX_HOME" : "CLAUDE_CONFIG_DIR"}).</span></label>}
    {save.error && <Alert variant="destructive">{save.error.message}</Alert>}
    <div className="flex justify-end gap-2"><Button type="button" variant="ghost" disabled={save.isPending} onClick={close}>Cancel</Button><Button type="submit" disabled={save.isPending}>Save</Button></div>
  </form>;
}

function AccountRow({ agent, account, writable, editing, onEdit }: {
  agent: AgentKind; account?: TaskAccount; writable: boolean; editing: boolean; onEdit(open: boolean): void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const label = account?.name ?? "Add account";
  const status = account && (!account.enabled ? "Disabled" : !account.available ? "Unavailable" : undefined);
  if (!writable) return <SettingsField>
    <UserRound className="size-5 shrink-0" /><span className="min-w-0 flex-1 wrap-anywhere">{label}</span>
    {status && <span className="text-sm text-muted-foreground">{status}</span>}
  </SettingsField>;
  return <>
    <SettingsAction ref={trigger} icon={account ? UserRound : UserRoundPlus} detail={status}
      aria-label={account ? `Edit ${AGENT_NAMES[agent]} ${label}${status ? ", " + status : ""}` : `Add account for ${AGENT_NAMES[agent]}`}
      aria-expanded={editing} aria-controls={editing ? id : undefined} onClick={() => onEdit(!editing)}>{label}</SettingsAction>
    {editing && <div id={id}><AccountForm agent={agent} account={account} close={() => {
      onEdit(false);
      trigger.current?.focus({ preventScroll: true });
    }} /></div>}
  </>;
}

export function CodingAccounts() {
  const query = useTaskAccounts();
  const [editing, setEditing] = useState<string>();
  if (query.error) return <Alert variant="destructive">{query.error.message} <Button variant="outline" onClick={() => void query.refetch()}>Retry</Button></Alert>;
  if (!query.data) return <p role="status">Loading accounts…</p>;
  const { accounts, writable } = query.data;
  return <SettingsPanel className="gap-5">{AGENT_KINDS.map(agent => {
    const profiles = accounts.filter(account => account.agent === agent);
    return <SettingsGroup key={agent} label={AGENT_NAMES[agent]}><SettingsCard>
      {profiles.map((account, index) => <Fragment key={account.id}>
        {index > 0 && <Separator />}
        <AccountRow agent={agent} account={account} writable={writable} editing={editing === account.id}
          onEdit={open => setEditing(open ? account.id : undefined)} />
      </Fragment>)}
      {writable && agent !== "antigravity" && <>
        {profiles.length > 0 && <Separator />}
        <AccountRow agent={agent} writable editing={editing === agent} onEdit={open => setEditing(open ? agent : undefined)} />
      </>}
    </SettingsCard></SettingsGroup>;
  })}{!writable && <p className="text-sm text-muted-foreground">Enable sign-in to manage coding accounts.</p>}</SettingsPanel>;
}

export function SpaceAccounts({ repoId }: { repoId: string }) {
  const query = useTaskAccounts();
  const save = useChangeAccount();
  if (!query.data) return query.error ? <Alert variant="destructive">{query.error.message}</Alert> : <p role="status">Loading default accounts…</p>;
  const { accounts, defaults, writable } = query.data;
  return <SettingsGroup label="Default accounts"><SettingsCard>{AGENT_KINDS.map((agent, index) => {
    const selected = defaults[repoId]?.[agent];
    return <Fragment key={agent}>
      {index > 0 && <Separator />}
      <Select disabled={!writable || save.isPending} value={selected ?? "unset"} onValueChange={id => save.mutate({ action: "default", repoId, agent, id: id === "unset" ? null : id })}>
        <SelectTrigger className="h-12 gap-3 rounded-xl bg-transparent px-0 text-base" aria-label={`${AGENT_NAMES[agent]} default account`}>
          <span className="flex-1 text-left">{AGENT_NAMES[agent]}</span>
          <span className="max-w-1/2 text-sm text-muted-foreground"><SelectValue /></span>
        </SelectTrigger>
        <SelectContent><SelectGroup><SelectItem value="unset">Not set</SelectItem>
          {accounts.filter(a => a.agent === agent && (a.enabled && a.available || a.id === selected)).map(a =>
            <SelectItem key={a.id} value={a.id} disabled={!a.enabled || !a.available}>{a.name}{!a.enabled || !a.available ? " · Unavailable" : ""}</SelectItem>)}
        </SelectGroup></SelectContent>
      </Select>
    </Fragment>;
  })}</SettingsCard>{save.error && <Alert variant="destructive">{save.error.message}</Alert>}</SettingsGroup>;
}
