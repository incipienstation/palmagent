import { useRef } from "react";
import type { Repo, TaskState, TaskStatus } from "@palmagent/shared";
import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { statusLabel } from "@/lib/status";
import { matchesTask } from "@/lib/task-order";
import { taskDirectoryFor } from "@/space-context";
import { FilterPanel } from "../patterns/FilterPanel";
import { searchCollection, type SearchFilter } from "../patterns/SearchResults";

export type TaskFilter = TaskStatus | "local" | "all";
const statuses: TaskStatus[] = ["awaiting_input", "awaiting_approval", "running", "queued", "idle", "failed", "cancelled", "archived"];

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
    name: "status", label: status === "local" ? "Local sessions" : statusLabel(status),
    matches: task => status === "local"
      ? task.sessionControl?.owner === "local" || task.sessionControl?.owner === "returning"
      : task.status === status,
    clear: () => onStatusChange("all"),
  });
  if (worktree && directories && worktree.directory !== "all") filters.push({
    name: "Worktree", label: `Worktree: ${directories.get(worktree.directory)}`,
    matches: task => taskDirectoryFor(task, repos) === worktree.directory,
    clear: () => worktree.onDirectoryChange("all"),
  });
  const result = searchCollection(tasks, query, (task, needle) => matchesTask(task, repos, needle), { trigger, filters });
  return { result, panel: { ...controls, trigger, filters, directories } };
}

export function TaskFilters({ trigger, filters, worktree, directories, status, onStatusChange }: ReturnType<typeof useTaskSearch>["panel"]) {
  return <FilterPanel trigger={trigger} filters={filters} title="Task filters"
    description={worktree ? `Tasks in ${worktree.repo.name}. Worktree filters only change this list.` : "Tasks across all your Spaces."}>
    <Field><FieldLabel htmlFor="space-status-filter">Status</FieldLabel>
      <Select value={status} onValueChange={value => onStatusChange(value as TaskFilter)}>
        <SelectTrigger id="space-status-filter"><SelectValue /></SelectTrigger><SelectContent><SelectGroup>
          <SelectItem value="all">All statuses</SelectItem>
          {statuses.map(value => <SelectItem key={value} value={value}>{statusLabel(value)}</SelectItem>)}
          <SelectItem value="local">Local sessions</SelectItem>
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
