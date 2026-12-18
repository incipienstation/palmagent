import { Feedback } from "@/design-system/patterns/Feedback";
import { LoadError, ListState, Status } from "@/design-system/patterns/ViewState";
import { PageBody } from "@/design-system/patterns/Page";
import { FormField } from "./ui/field";
import { SpaceAccounts } from "./CodingAccounts";
import { Pending } from "@/components/ui/spinner";
import { Fragment, useId, useRef, useState, type ReactElement } from "react";
import { Folder, GitBranch } from "lucide-react";
import { useIsMutating, useMutation } from "@tanstack/react-query";
import { useActionState } from "../action-state";
import { spaceQualifier } from "../space-context";
import { Dialog, DialogContent, DialogTrigger } from "./ui/dialog";
import type { Repo } from "@palmagent/shared";
import { useSpaceOperations } from "../hooks/remote-operations";
import { useRepos } from "../hooks/useRepos";
import { cacheSession } from "../query-lifecycle";
import { queryClient } from "../query-client";
import { clientReadKeys } from "../client-query-keys";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Separator } from "./ui/separator";
import { SettingsAction, SettingsCard, SettingsHelp, SettingsPageHeader, SettingsPanel } from "./SettingsLayout";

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
  return <form aria-label={`Base branch for ${repo.name}`}
    onSubmit={event => { event.preventDefault(); if (!busy && value.trim() && value.trim() !== repo.defaultBaseRef) save.mutate(value); }}>
    <FormField variant="settings" id={id} label="Base branch" disabled={busy}
      error={save.isError && (save.error.message || "Could not save base branch.")}
      description={save.isSuccess && <Feedback state="success">Saved. Applies to new tasks and routines.</Feedback>}
      action={<Button type="submit" variant="outline" disabled={busy || !value.trim() || value.trim() === repo.defaultBaseRef} aria-label="Save base branch">
        {busy ? <Pending>Saving…</Pending> : "Save"}
      </Button>}>
      <Input value={value} onChange={event => { setDraft(event.target.value === repo.defaultBaseRef ? null : event.target.value); save.reset(); }}
        autoCapitalize="off" autoCorrect="off" spellCheck={false} />
    </FormField>
  </form>;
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

export function SpaceSettings() {
  const { repos, loading, error, refresh, refreshing } = useRepos();
  const spaces = [...repos.values()];
  return <SettingsPanel aria-label="Registered Spaces">
    <ListState hasRows={!!spaces.length} loading={loading} label="Loading Spaces"
      error={error && <LoadError busy={refreshing} onRetry={() => void refresh().catch(() => {})}>{error}</LoadError>}
      empty={<Status>No Spaces registered.</Status>} />
    {spaces.length > 0 && <SettingsCard>{spaces.map((repo, index) => {
      const qualifier = spaceQualifier(repo, repos);
      return <Fragment key={repo.id}>
        {index > 0 && <Separator />}
        <SpaceSettingsEditor repo={repo}>
          <SettingsAction icon={repo.vcs === "none" ? Folder : GitBranch} detail={repo.defaultBaseRef}>
            {repo.name}
            {qualifier && <span className="block text-xs text-muted-foreground">{qualifier}</span>}
          </SettingsAction>
        </SpaceSettingsEditor>
      </Fragment>;
    })}</SettingsCard>}
  </SettingsPanel>;
}
