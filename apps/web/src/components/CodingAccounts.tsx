import { ViewState } from "@/design-system/patterns/ViewState";
import { useReadError } from "@/hooks/useReadError";
import { ActionFeedback } from "@/design-system/patterns/Feedback";
import { Fragment, useId, useRef, useState } from "react";
import { UserRound, UserRoundPlus } from "lucide-react";
import { Separator } from "./ui/separator";
import { AGENT_KINDS, AGENT_NAMES, type AgentKind, type TaskAccount, type TaskAccountChange } from "@palmagent/shared";
import { useChangeAccount, useTaskAccounts } from "../hooks/useTaskAccounts";
import { EditSheet } from "@/design-system/patterns/DiscardChanges";
import type { FocusReturn } from "@/design-system/patterns/FocusReturn";
import { Input } from "./ui/input";
import { EditField } from "@/design-system/patterns/EditForm";
import { SelectItem } from "./ui/select";
import { SettingsAction, SettingsCard, SettingsDetail, SettingsField, SettingsGroup, SettingsPanel, SettingsSelectRow, SettingsSwitchRow } from "./SettingsLayout";

function AccountForm({ agent, account, close, returnFocus }: {
  agent: AgentKind; account?: TaskAccount; close(): void; returnFocus: FocusReturn;
}) {
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const [name, setName] = useState(account?.name ?? "");
  const [directory, setDirectory] = useState("");
  const [enabled, setEnabled] = useState(account?.enabled ?? true);
  const save = useChangeAccount();
  function submit() {
    const edit: TaskAccountChange | undefined = account ? { action: "edit", id: account.id, name, enabled }
      : agent !== "antigravity" ? { action: "add", agent, name, directory } : undefined;
    if (edit) save.mutate(edit, { onSuccess: close });
  }
  const dirty = name.trim() !== (account?.name ?? "") || enabled !== (account?.enabled ?? true) || !!directory.trim();
  return <EditSheet title={(account ? "Edit " : "Add ") + AGENT_NAMES[agent] + " account"} action="Save"
    busy={save.isPending} error={save.error?.message} dirty={dirty} disabled={!!account && !dirty}
    input={input} returnFocus={returnFocus} onCancel={close} onSubmit={submit}
    errors={{
      [id + "-name"]: !name.trim() ? "Enter an account name." : undefined,
      [id + "-directory"]: !account && !directory.trim() ? "Enter a login profile directory." : undefined,
    }}>
    <EditField label="Account name" id={id + "-name"}>
      <Input ref={input} maxLength={80} value={name} onChange={e => setName(e.target.value)} />
    </EditField>
    {account ? <SettingsSwitchRow label="Use for new tasks" id={id + "-enabled"} disabled={save.isPending} checked={enabled} onCheckedChange={setEnabled} /> :
      <EditField label="Login profile directory" id={id + "-directory"}
        description={`Use the directory you signed in with on this host (${agent === "codex" ? "CODEX_HOME" : "CLAUDE_CONFIG_DIR"}).`}>
        <Input value={directory} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={e => setDirectory(e.target.value)} />
      </EditField>}
  </EditSheet>;
}

function AccountRow({ agent, account, writable, editing, onEdit }: {
  agent: AgentKind; account?: TaskAccount; writable: boolean; editing: boolean; onEdit(open: boolean): void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const label = account?.name ?? "Add account";
  const status = account && (!account.enabled ? "Disabled" : !account.available ? "Unavailable" : undefined);
  if (!writable) return <SettingsField icon={UserRound}>
    <span className="min-w-0 flex-1 wrap-anywhere">{label}</span>
    {status && <SettingsDetail>{status}</SettingsDetail>}
  </SettingsField>;
  return <>
    <SettingsAction ref={trigger} icon={account ? UserRound : UserRoundPlus} detail={status}
      aria-label={account ? `Edit ${AGENT_NAMES[agent]} ${label}${status ? ", " + status : ""}` : `Add account for ${AGENT_NAMES[agent]}`}
      aria-haspopup="dialog" onClick={() => onEdit(true)}>{label}</SettingsAction>
    {editing && <AccountForm agent={agent} account={account} returnFocus={trigger} close={() => onEdit(false)} />}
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
