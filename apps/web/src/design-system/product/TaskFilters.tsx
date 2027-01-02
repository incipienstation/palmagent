import { useRef } from "react";
import type { Repo, TaskState } from "@palmagent/shared";
import { ToggleGroup, ToggleGroupItem } from "@/shared/ui/toggle-group";
import { Field, FieldLabel } from "@/shared/ui/field";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/shared/ui/select";
import { displayStatus, isTaskStatus, statusLabels, statusOrder, type TaskFilter } from "@/lib/status";
import { taskDirectoryFor, taskMatcher } from "@/space-context";
import { FilterPanel } from "@/shared/ui/patterns/FilterPanel";
import { searchCollection, type SearchFilter } from "@/shared/ui/patterns/SearchResults";

export function TaskGroupingControl({ value, onChange, variant }: {
  value: "status" | "space"; onChange(value: "status" | "space"): void; variant?: "inline" | "segmented";
}) {
  return <ToggleGroup type="single" variant={variant} aria-label="Group tasks by" value={value}
    onValueChange={next => { if (next === "status" || next === "space") onChange(next); }}>
    <ToggleGroupItem value="status">Status</ToggleGroupItem>
    <ToggleGroupItem value="space">Space</ToggleGroupItem>
  </ToggleGroup>;
}

type Controls = {
  status: TaskFilter;
  onStatusChange(value: TaskFilter): void;
  worktree?: { repo: Repo; directory: string; onDirectoryChange(value: string): void };
};

function taskFilterDirectories(repo: Repo, repos: Map<string, Repo>, tasks: TaskState[], directory: string) {
  const directories = new Map<string, string>();
  for (const task of tasks) {
    if (task.repoId !== repo.id) continue;
    const path = taskDirectoryFor(task, repos);
    directories.set(path, path === repo.path ? "Default folder" : task.branch || path.split("/").at(-1) || path);
  }
  if (directory !== "all" && !directories.has(directory)) directories.set(directory, directory.split("/").at(-1) || directory);
  return directories;
}

export function useTaskSearch(tasks: TaskState[], repos: Map<string, Repo>, query: string, controls: Controls) {
  const trigger = useRef<HTMLButtonElement>(null);
  const { status, onStatusChange, worktree } = controls;
  const directories = worktree && taskFilterDirectories(worktree.repo, repos, tasks, worktree.directory);
  const filters: SearchFilter<TaskState>[] = [];
  if (status !== "all") filters.push({
    name: "status", label: statusLabels[status],
    matches: task => displayStatus(task) === status,
    clear: () => onStatusChange("all"),
  });
  if (worktree && directories && worktree.directory !== "all") filters.push({
    name: "Worktree", label: `Worktree: ${directories.get(worktree.directory)}`,
    matches: task => taskDirectoryFor(task, repos) === worktree.directory,
    clear: () => worktree.onDirectoryChange("all"),
  });
  const result = searchCollection(tasks, query, taskMatcher(repos), { trigger, filters });
  const present = new Set(tasks.map(displayStatus));
  const statuses = statusOrder.filter(key => isTaskStatus(key) || present.has(key) || key === status);
  return { result, panel: { ...controls, trigger, filters, directories, statuses } };
}

export function TaskFilters({ unarchived, trigger, filters, worktree, directories, statuses, status, onStatusChange }: ReturnType<typeof useTaskSearch>["panel"] & { unarchived?: boolean }) {
  return <FilterPanel trigger={trigger} filters={filters} title="Task filters"
    description={worktree ? `Tasks in ${worktree.repo.name}. Worktree filters only change this list.` : "Tasks across all your Spaces."}>
    <Field><FieldLabel htmlFor="space-status-filter">Status</FieldLabel>
      <Select value={status} onValueChange={value => onStatusChange(value as TaskFilter)}>
        <SelectTrigger id="space-status-filter"><SelectValue /></SelectTrigger><SelectContent><SelectGroup>
          <SelectItem value="all">{unarchived ? "Unarchived" : "All statuses"}</SelectItem>
          {statuses.map(value => <SelectItem key={value} value={value}>{statusLabels[value]}</SelectItem>)}
        </SelectGroup></SelectContent>
      </Select>
    </Field>
    {worktree && directories && <Field><FieldLabel htmlFor="space-worktree-filter">Worktree</FieldLabel>
      <Select value={worktree.directory} onValueChange={worktree.onDirectoryChange}>
        <SelectTrigger id="space-worktree-filter" className="min-w-0"><SelectValue /></SelectTrigger><SelectContent><SelectGroup>
          <SelectItem value="all">All Worktrees</SelectItem>
          {[...directories].map(([path, label]) => <SelectItem key={path} value={path}>{label}</SelectItem>)}
        </SelectGroup></SelectContent>
      </Select>
    </Field>}
  </FilterPanel>;
}
