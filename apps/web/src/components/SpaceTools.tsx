import { useRef, useState, type RefObject } from "react";
import type { Repo, TaskState, TaskStatus } from "@palmagent/shared";
import { MoreHorizontal, Settings, Terminal, Trash2 } from "lucide-react";
import { navigate } from "../router";
import { navigationHash } from "../navigation";
import { removeRepo, useRepoMutations } from "../repo-mutations";
import { Separator } from "./ui/separator";
import { SettingsAction, SettingsCard } from "./SettingsLayout";
import { SpaceSettingsEditor } from "./SpaceSettings";
import { RemoveSpaceDialog } from "./RemoveSpaceDialog";
import { Pending } from "./ui/spinner";
import { spacePath, taskDirectoryFor } from "../space-context";
import { statusLabel } from "../lib/status";
import { FilterChips, FilterPanel, type ActiveFilter } from "@/design-system/patterns/FilterPanel";
import { IconButton } from "./ui/button";
import { Drawer, DrawerBody, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle, DrawerTrigger } from "./ui/drawer";
import { Field, FieldLabel } from "./ui/field";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "./ui/select";

export type TaskFilter = TaskStatus | "local" | "all";
const statuses: TaskStatus[] = ["awaiting_input", "awaiting_approval", "running", "queued", "idle", "failed", "cancelled", "archived"];

type TaskFilterProps = {
  trigger: RefObject<HTMLButtonElement | null>;
  repo?: Repo;
  directories: Map<string, string>;
  directory: string;
  onDirectoryChange: (value: string) => void;
  status: TaskFilter;
  onStatusChange: (value: TaskFilter) => void;
};

export function taskFilterDirectories(repo: Repo | undefined, repos: Map<string, Repo>, tasks: TaskState[], directory: string) {
  const directories = new Map<string, string>();
  if (repo) for (const task of tasks) {
    if (task.repoId !== repo.id) continue;
    const path = taskDirectoryFor(task, repos);
    directories.set(path, path === repo.path ? "Default folder" : task.branch || path.split("/").at(-1) || path);
  }
  if (directory !== "all" && !directories.has(directory)) directories.set(directory, directory.split("/").at(-1) || directory);
  return directories;
}

function activeFilters({ repo, directories, directory, onDirectoryChange, status, onStatusChange }: TaskFilterProps) {
  const filters: ActiveFilter[] = [];
  if (status !== "all") filters.push({ name: "status", label: status === "local" ? "Local sessions" : statusLabel(status), clear: () => onStatusChange("all") });
  if (repo && directory !== "all") filters.push({ name: "Worktree", label: `Worktree: ${directories.get(directory)}`, clear: () => onDirectoryChange("all") });
  return filters;
}

export function TaskFilters(props: TaskFilterProps) {
  const { trigger, repo, directories, directory, onDirectoryChange, status, onStatusChange } = props;
  return <FilterPanel trigger={trigger} filters={activeFilters(props)} title="Task filters"
    description={repo ? `Tasks in ${repo.name}. Worktree filters only change this list.` : "Tasks across all your Spaces."}>
    <Field><FieldLabel htmlFor="space-status-filter">Status</FieldLabel>
      <Select value={status} onValueChange={value => onStatusChange(value as TaskFilter)}>
        <SelectTrigger id="space-status-filter"><SelectValue /></SelectTrigger><SelectContent><SelectGroup>
          <SelectItem value="all">All statuses</SelectItem>
          {statuses.map(value => <SelectItem key={value} value={value}>{statusLabel(value)}</SelectItem>)}
          <SelectItem value="local">Local sessions</SelectItem>
        </SelectGroup></SelectContent>
      </Select>
    </Field>
    {repo && <Field><FieldLabel htmlFor="space-worktree-filter">Worktree</FieldLabel>
      <Select value={directory} onValueChange={onDirectoryChange}>
        <SelectTrigger id="space-worktree-filter" className="min-w-0"><SelectValue /></SelectTrigger><SelectContent><SelectGroup>
          <SelectItem value="all">All Worktrees</SelectItem>
          {[...directories].map(([path, label]) => <SelectItem key={path} value={path}>{label}</SelectItem>)}
        </SelectGroup></SelectContent>
      </Select>
    </Field>}
  </FilterPanel>;
}

export function TaskFilterChips(props: TaskFilterProps) {
  return <FilterChips filters={activeFilters(props)} trigger={props.trigger} />;
}

export function SpaceDetails({ repo }: { repo: Repo }) {
  const [open, setOpen] = useState(false);
  const close = useRef<HTMLButtonElement>(null);
  const removeButton = useRef<HTMLButtonElement>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const removing = useRepoMutations().removing.has(repo.id);
  async function remove() {
    const removed = await removeRepo(repo);
    if (removed && navigationHash() === "#" + spacePath(repo.id)) navigate("/spaces", { replace: true });
  }
  return <Drawer open={open} onOpenChange={setOpen}>
    <DrawerTrigger asChild><IconButton aria-label="Space details"><MoreHorizontal /></IconButton></DrawerTrigger>
    <DrawerContent onOpenAutoFocus={event => { event.preventDefault(); close.current?.focus(); }}>
      <DrawerHeader><DrawerTitle closeRef={close} closeLabel="Close Space details" className="min-w-0 wrap-anywhere">{repo.name}</DrawerTitle>
        <DrawerDescription className="sr-only">Space information and tools.</DrawerDescription>
      </DrawerHeader>
      <DrawerBody className="flex flex-col gap-4">
        <div><p className="text-sm font-medium">Connected folder</p><p className="mt-1 break-all text-sm text-muted-foreground">{repo.path}</p>
          {repo.vcs !== "none" && <p className="mt-1 text-sm text-muted-foreground">Includes tasks in all Worktrees.</p>}
        </div>
        <SettingsCard>
          <SettingsAction icon={Terminal} onClick={() => { setOpen(false); navigate("/terminals/repo/" + encodeURIComponent(repo.id)); }}>Terminals</SettingsAction>
          <Separator />
          <SpaceSettingsEditor repo={repo}><SettingsAction icon={Settings}>Space settings</SettingsAction></SpaceSettingsEditor>
        </SettingsCard>
        <SettingsCard>
          <SettingsAction ref={removeButton} icon={Trash2} showChevron={false} className="text-destructive" disabled={removing} onClick={() => setConfirmRemove(true)}>
            {removing ? <Pending>Removing Space…</Pending> : "Remove Space"}
          </SettingsAction>
        </SettingsCard>
      </DrawerBody>
      {confirmRemove && <RemoveSpaceDialog repo={repo} onClose={() => setConfirmRemove(false)}
        onConfirm={() => void remove()} returnFocus={() => removeButton.current?.disabled ? close.current : removeButton.current} />}
    </DrawerContent>
  </Drawer>;
}
