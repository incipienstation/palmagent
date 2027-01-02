import { ActionFeedback, Feedback } from "@/shared/ui/patterns/Feedback";
import { PageBody } from "@/shared/ui/patterns/Page";
import { FormField } from "@/shared/ui/field";
import { useChangeAccount, useTaskAccounts } from "@/hooks/useTaskAccounts";
import { AccountState } from "./AccountState";
import { SelectItem } from "@/shared/ui/select";
import { useId, useRef, useState, type ReactElement } from "react";
import { useIsMutating, useMutation } from "@tanstack/react-query";
import { useActionState } from "@/action-state";
import { Dialog, DialogContent, DialogTrigger } from "@/shared/ui/dialog";
import { AGENT_KINDS, AGENT_NAMES, type Repo } from "@palmagent/shared";
import { useSpaceOperations } from "@/hooks/remote-operations";
import { cacheSession } from "@/query-lifecycle";
import { queryClient } from "@/query-client";
import { clientReadKeys } from "@/client-query-keys";
import { EditForm, FormActions } from "@/shared/ui/patterns/EditForm";
import { Input } from "@/shared/ui/input";
import { SettingsCard, SettingsGroup, SettingsSelectRow, SettingsHelp, SettingsPageHeader, SettingsPanel } from "./SettingsLayout";

function BaseBranchForm({ repo }: { repo: Repo }) {
  const id = useId();
  const operations = useSpaceOperations();
  const [draft, setDraft] = useActionState<string | null>(`space:${repo.id}:base-branch-draft`, null);
  const value = draft ?? repo.defaultBaseRef;
  const mutationKey = ["space-base-branch", repo.id];
  const busy = useIsMutating({ mutationKey }) > 0;
  const save = useMutation({
    mutationKey,
    mutationFn: async (submitted: string) => {
      const generation = cacheSession();
      const actual = await operations.update(repo.id, submitted.trim());
      if (generation !== cacheSession()) return;
      queryClient.setQueryData<Repo[]>(clientReadKeys.repos(), current => current?.map(item => item.id === actual.id ? actual : item));
      setDraft(current => current === submitted ? null : current);
    },
  });
  return <EditForm aria-label={`Base branch for ${repo.name}`} busy={busy}
    disabled={!value.trim() || value.trim() === repo.defaultBaseRef} onSubmit={() => save.mutate(value)}>
    <FormField variant="settings" id={id} label="Base branch" disabled={busy}
      error={save.isError && (save.error.message || "Could not save base branch.")}
      description={save.isSuccess && <Feedback state="success">Saved. Applies to new tasks and routines.</Feedback>}
      action={<FormActions inline action="Save" label="Save base branch" />}>
      <Input value={value} onChange={event => { setDraft(event.target.value === repo.defaultBaseRef ? null : event.target.value); save.reset(); }}
        autoCapitalize="off" autoCorrect="off" spellCheck={false} />
    </FormField>
  </EditForm>;
}

function SpaceAccounts({ repoId }: { repoId: string }) {
  const query = useTaskAccounts();
  const save = useChangeAccount();
  if (!query.data) return <AccountState query={query} />;
  const { accounts, defaults, writable } = query.data;
  return <SettingsGroup label="Default accounts"><AccountState query={query} /><SettingsCard divided>{AGENT_KINDS.map(agent => {
    const selected = defaults[repoId]?.[agent];
    return <SettingsSelectRow key={agent} label={AGENT_NAMES[agent] + " default account"} labelContent={AGENT_NAMES[agent]}
      disabled={!writable || save.isPending} value={selected ?? "unset"} onValueChange={id => save.mutate({ action: "default", repoId, agent, id: id === "unset" ? null : id })}>
      <SelectItem value="unset">Not set</SelectItem>
      {accounts.filter(a => a.agent === agent && (a.enabled && a.available || a.id === selected)).map(a =>
        <SelectItem className="wrap-anywhere" key={a.id} value={a.id} disabled={!a.enabled || !a.available}>{a.name}{!a.enabled || !a.available ? " · Unavailable" : ""}</SelectItem>)}
    </SettingsSelectRow>;
  })}</SettingsCard><ActionFeedback pending={save.isPending} error={save.error?.message} /></SettingsGroup>;
}

export function SpaceSettingsEditor({ repo, children }: { repo: Repo; children: ReactElement }) {
  const [open, setOpen] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild>{children}</DialogTrigger>
    <DialogContent layout="page" showClose={false} aria-describedby={undefined}
      onOpenAutoFocus={event => { event.preventDefault(); title.current?.focus({ preventScroll: true }); }}>
      <SettingsPageHeader title={repo.name} titleRef={title} backLabel="Back" onBack={() => setOpen(false)} />
      <PageBody>
        <SettingsPanel>
          <p className="px-3 text-sm wrap-anywhere text-muted-foreground">{repo.path}</p>
          {repo.vcs !== "none" && <SettingsCard><BaseBranchForm repo={repo} /></SettingsCard>}
          <SpaceAccounts repoId={repo.id} />
          {repo.vcs !== "none" && <SettingsHelp title="Base branch details">
            <p>Base branches apply to new isolated tasks and routines.</p>
            <p>Use an existing local branch or Git ref, such as main or origin/develop. Branches are not fetched automatically.</p>
          </SettingsHelp>}
        </SettingsPanel>
      </PageBody>
    </DialogContent>
  </Dialog>;
}
