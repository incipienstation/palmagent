import { SpaceAccounts } from "./CodingAccounts";
import { Pending } from "@/components/ui/spinner";
import { Fragment, useId, useRef, useState, type ReactElement } from "react";
import { Folder, GitBranch } from "lucide-react";
import { useIsMutating, useMutation } from "@tanstack/react-query";
import { useActionState } from "../action-state";
import { spaceQualifier } from "../space-context";
import { Dialog, DialogContent, DialogTrigger } from "./ui/dialog";
import { ScrollArea } from "./ui/scroll-area";
import type { Repo } from "@palmagent/shared";
import { useSpaceOperations } from "../hooks/remote-operations";
import { useRepos } from "../hooks/useRepos";
import { cacheSession } from "../query-lifecycle";
import { queryClient } from "../query-client";
import { clientReadKeys } from "../client-query-keys";
import { Alert } from "./ui/alert";
import { Button } from "./ui/button";
import { FieldLabel } from "./ui/field";
import { Input } from "./ui/input";
import { Separator } from "./ui/separator";
import { SettingsAction, SettingsCard, SettingsField, SettingsHelp, SettingsPageHeader, SettingsPanel } from "./SettingsLayout";
import { Skeleton } from "./ui/skeleton";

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
    <SettingsField orientation="vertical" data-invalid={save.isError} data-disabled={busy}>
      <FieldLabel variant="setting" htmlFor={id}>Base branch</FieldLabel>
      <div className="flex items-center gap-2">
        <Input id={id} value={value} disabled={busy} aria-invalid={save.isError}
          onChange={event => { setDraft(event.target.value === repo.defaultBaseRef ? null : event.target.value); save.reset(); }}
          autoCapitalize="off" autoCorrect="off" spellCheck={false} />
        <Button type="submit" variant="outline" disabled={busy || !value.trim() || value.trim() === repo.defaultBaseRef} aria-label="Save base branch">
          {busy ? <Pending>Saving…</Pending> : "Save"}
        </Button>
      </div>
      {save.isError && <Alert variant="destructive">{save.error.message || "Could not save base branch."}</Alert>}
      {save.isSuccess && <p role="status" className="text-xs text-muted-foreground">Saved. Applies to new tasks and routines.</p>}
    </SettingsField>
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
      <ScrollArea className="flex-1" contentClassName="mx-auto w-full max-w-xl px-4 pt-1 pb-[calc(1.5rem+var(--safe-bottom))]">
        <SettingsPanel className="gap-5">
          <p className="px-3 text-sm wrap-anywhere text-muted-foreground">{repo.path}</p>
          {repo.vcs !== "none" && <SettingsCard><BaseBranchForm repo={repo} /></SettingsCard>}
          <SpaceAccounts repoId={repo.id} />
          {repo.vcs !== "none" && <SettingsHelp title="Base branch details">
            <p>Base branches apply to new isolated tasks and routines.</p>
            <p>Use an existing local branch or Git ref, such as main or origin/develop. Branches are not fetched automatically.</p>
          </SettingsHelp>}
        </SettingsPanel>
      </ScrollArea>
    </DialogContent>
  </Dialog>;
}

export function SpaceSettings() {
  const { repos, loading, error, refresh, refreshing } = useRepos();
  const spaces = [...repos.values()];
  return <SettingsPanel aria-label="Registered Spaces">
    {loading && <Skeleton className="h-24 w-full" aria-label="Loading spaces" />}
    {error && <><Alert variant="destructive">{error}</Alert><Button variant="outline" disabled={refreshing} onClick={() => void refresh().catch(() => {})}>Retry</Button></>}
    {!loading && !error && spaces.length === 0 && <p className="text-sm text-muted-foreground">No Spaces registered.</p>}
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
