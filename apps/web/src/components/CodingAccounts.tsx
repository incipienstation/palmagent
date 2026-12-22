import { ViewState } from "@/design-system/patterns/ViewState";
import { useReadError } from "@/hooks/useReadError";
import { ActionFeedback } from "@/design-system/patterns/Feedback";
import { Fragment, useId, useRef, useState } from "react";
import { UserRound, UserRoundPlus } from "lucide-react";
import { Separator } from "./ui/separator";
import { AGENT_KINDS, AGENT_NAMES, type AgentKind, type TaskAccount, type TaskAccountChange } from "@palmagent/shared";
import { useChangeAccount, useTaskAccounts } from "../hooks/useTaskAccounts";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { FormField } from "./ui/field";
import { SelectItem } from "./ui/select";
import { SettingsAction, SettingsCard, SettingsDetail, SettingsField, SettingsGroup, SettingsPanel, SettingsSelectRow, SettingsSwitchRow } from "./SettingsLayout";

function AccountForm({ agent, account, close }: { agent: AgentKind; account?: TaskAccount; close(): void }) {
  const id = useId();
  const [name, setName] = useState(account?.name ?? "");
  const [directory, setDirectory] = useState("");
  const [enabled, setEnabled] = useState(account?.enabled ?? true);
  const save = useChangeAccount();
  return <form className="flex flex-col pb-3" onSubmit={event => {
    event.preventDefault();
    const edit: TaskAccountChange | undefined = account ? { action: "edit", id: account.id, name, enabled }
      : agent !== "antigravity" ? { action: "add", agent, name, directory } : undefined;
    if (edit) save.mutate(edit, { onSuccess: close });
  }}>
    <FormField variant="settings" label="Account name" id={id + "-name"}>
      <Input autoFocus required maxLength={80} value={name} onChange={e => setName(e.target.value)} />
    </FormField>
    {account ? <SettingsSwitchRow label="Use for new tasks" id={id + "-enabled"} checked={enabled} onCheckedChange={setEnabled} /> :
      <FormField variant="settings" label="Login profile directory" id={id + "-directory"}
        description={`Use the directory you signed in with on this host (${agent === "codex" ? "CODEX_HOME" : "CLAUDE_CONFIG_DIR"}).`}>
        <Input required value={directory} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={e => setDirectory(e.target.value)} />
      </FormField>}
    <ActionFeedback pending={save.isPending} error={save.error?.message} />
    <div className="flex justify-end gap-2 pt-2"><Button type="button" variant="ghost" disabled={save.isPending} onClick={close}>Cancel</Button><Button type="submit" pending={save.isPending}>Save</Button></div>
  </form>;
}

function AccountRow({ agent, account, writable, editing, onEdit }: {
  agent: AgentKind; account?: TaskAccount; writable: boolean; editing: boolean; onEdit(open: boolean): void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const label = account?.name ?? "Add account";
  const status = account && (!account.enabled ? "Disabled" : !account.available ? "Unavailable" : undefined);
  if (!writable) return <SettingsField icon={UserRound}>
    <span className="min-w-0 flex-1 wrap-anywhere">{label}</span>
    {status && <SettingsDetail>{status}</SettingsDetail>}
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

function AccountState({ query }: { query: ReturnType<typeof useTaskAccounts> }) {
  const error = useReadError(query);
  return <ViewState compact label="Loading accounts" pending={query.isFetching} hasRows={!!query.data} loaded={!!query.data}
    error={error} retry={{ busy: query.isFetching, onRetry: () => void query.refetch() }} />;
}

export function CodingAccounts() {
  const query = useTaskAccounts();
  const [editing, setEditing] = useState<string>();
  if (!query.data) return <AccountState query={query} />;
  const { accounts, writable } = query.data;
  return <SettingsPanel><AccountState query={query} />{AGENT_KINDS.map(agent => {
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
  if (!query.data) return <AccountState query={query} />;
  const { accounts, defaults, writable } = query.data;
  return <SettingsGroup label="Default accounts"><AccountState query={query} /><SettingsCard>{AGENT_KINDS.map((agent, index) => {
    const selected = defaults[repoId]?.[agent];
    return <Fragment key={agent}>
      {index > 0 && <Separator />}
      <SettingsSelectRow label={AGENT_NAMES[agent] + " default account"} labelContent={AGENT_NAMES[agent]}
        disabled={!writable || save.isPending} value={selected ?? "unset"} onValueChange={id => save.mutate({ action: "default", repoId, agent, id: id === "unset" ? null : id })}>
        <SelectItem value="unset">Not set</SelectItem>
        {accounts.filter(a => a.agent === agent && (a.enabled && a.available || a.id === selected)).map(a =>
          <SelectItem className="wrap-anywhere" key={a.id} value={a.id} disabled={!a.enabled || !a.available}>{a.name}{!a.enabled || !a.available ? " · Unavailable" : ""}</SelectItem>)}
      </SettingsSelectRow>
    </Fragment>;
  })}</SettingsCard><ActionFeedback pending={save.isPending} error={save.error?.message} /></SettingsGroup>;
}
