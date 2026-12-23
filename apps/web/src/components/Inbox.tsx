import { OpenOverlayItem } from "@/design-system/patterns/ActionMenu";
import { TaskTitleGroup } from "./TaskTitle";
import { LoadError } from "@/design-system/patterns/Feedback";
import { SearchResults } from "@/design-system/patterns/SearchResults";
import { CollectionGroup, CollectionScreen } from "@/design-system/screens/CollectionScreen";
import { TaskRow } from "@/design-system/product/TaskRow";
import { Pending } from "@/components/ui/spinner";
import { mutateTask, useTaskMutations } from "../task-mutations";
import { useTaskRowMotion } from "../hooks/useTaskRowMotion";
import type { Repo, TaskState, TaskStatus } from "@palmagent/shared";
import { Archive, Inbox as InboxIcon, Folder, FolderOpen, GitPullRequest, Plus } from "lucide-react";
import { createContext, memo, useContext, useEffect, useRef, useState, type ReactNode, type Ref } from "react";

import { Button, IconButton } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group";
import { useStoredPreference } from "../hooks/useStoredPreference";
import { canArchiveTask, compareTasks, groupTasks, needsResponse } from "@/lib/task-order";
import { taskTitle } from "@/lib/task-title";
import { statusLabel, statusSection } from "@/lib/status";
import type { Inbox } from "../hooks/useInbox";
import { useRepos } from "../hooks/useRepos";

import { goBackTo, navigate } from "../router";
import { useAppNavigation } from "./AppNavigation";
import { AppBar } from "./AppShell";
import { SpaceDetails } from "./SpaceTools";
import { TaskFilters, useTaskSearch, type TaskFilter } from "@/design-system/product/TaskFilters";
import { useActionState } from "../action-state";
import { sessionSearchScope } from "../session-search";
import { Alert } from "./ui/alert";
import { EmptyState } from "./EmptyState";
import { PrChip, PrSheet } from "./PrChip";
import { SessionActionsMenu } from "./SessionActionsMenu";
import { ArchiveTaskDialog } from "./ArchiveTaskDialog";
import { SwipeToArchive } from "./SwipeToArchive";
import { DropdownMenuItem } from "./ui/dropdown-menu";
import { newTaskPath, spacePath, spaceQualifier } from "../space-context";

// Resolve Space group headings from the shared repository snapshot.
const ReposContext = createContext<Map<string, Repo>>(new Map());

// Attention-ordered grouping. Every status the backend can emit is represented
// Empty groups stay out of the way; every non-empty state remains reachable.
type InboxStatus = TaskStatus | "local";
const GROUP_ORDER: InboxStatus[] = [
  "awaiting_input",
  "awaiting_approval",
  "running",
  "queued",
  "local",
  "idle",
  "failed",
  "cancelled",
  "archived",
];
function taskPriority(task: TaskState): number {
  return GROUP_ORDER.indexOf(task.sessionControl && (task.sessionControl.owner === "local" || task.sessionControl.owner === "returning") ? "local" : task.status);
}
type Grouping = "status" | "space";
const groupingPreference = "pref:mobile-task-grouping";
function readGrouping(): Grouping {
  try { return localStorage.getItem(groupingPreference) === "space" ? "space" : "status"; }
  catch { return "status"; }
}

// Existing Space groups keep their stored collapse keys when rendered on mobile.
const MOBILE_STATUS_KEYS: Record<string, string> = {
  "Needs input": "awaiting_input",
  "Needs approval": "awaiting_approval",
  Working: "running",
  Queued: "queued",
  "Local shell": "local",
  "Live preview": "returning",
  Reconnecting: "reconnecting",
  "Sync issue": "sync_issue",
  Failed: "failed",
  Stopped: "stopped",
  Done: "idle",
  Cancelled: "cancelled",
  Archived: "archived",
};
const MOBILE_STATUS_ORDER = Object.keys(MOBILE_STATUS_KEYS);

const InboxRow = memo(function InboxRow({ task, showSpace, compact, groupedByStatus }: { task: TaskState; showSpace: boolean; compact: boolean; groupedByStatus: boolean }) {
  const repos = useContext(ReposContext);
  const repo = showSpace ? repos.get(task.repoId) : undefined;
  const qualifier = repo ? spaceQualifier(repo, repos) : undefined;
  const spaceLabel = showSpace ? [qualifier, repo?.name ?? "Unavailable Space"].filter(Boolean).join(" · ") : undefined;
  const [prsOpen, setPrsOpen] = useState(false);
  const menuTrigger = useRef<HTMLButtonElement>(null);
  const prs = task.prs;
  const singlePr = prs?.length === 1 ? prs[0] : undefined;
  const pending = useTaskMutations().get(task.taskId)?.pending;
  const canArchive = !pending && canArchiveTask(task);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const requestArchive = () => setConfirmArchive(true);
  return (
    <SwipeToArchive disabled={!canArchive || confirmArchive} onArchive={requestArchive}>
      <TaskRow task={task} space={spaceLabel} compact={compact} groupedByStatus={groupedByStatus}
        onOpen={() => navigate(`/task/${encodeURIComponent(task.taskId)}`, { resumeReading: true })}
        related={!!prs?.length && <PrChip prs={prs} subtle />}
        actions={
          <SessionActionsMenu deferMount task={task} label={`Actions for ${taskTitle(task)}`} triggerRef={menuTrigger} lifecycle={
            <OpenOverlayItem disabled={!canArchive} onOpen={requestArchive}><Archive />Archive</OpenOverlayItem>
          }>
            {compact && !!prs?.length && (singlePr
              ? <DropdownMenuItem asChild><a href={singlePr.url} target="_blank" rel="noreferrer"><GitPullRequest />PR #{singlePr.number}</a></DropdownMenuItem>
              : <OpenOverlayItem onOpen={() => setPrsOpen(true)}><GitPullRequest />Pull requests ({prs.length})</OpenOverlayItem>)}
          </SessionActionsMenu>
        } />
      {prsOpen && prs && <PrSheet prs={prs} open={prsOpen} onOpenChange={setPrsOpen} returnFocus={menuTrigger} />}
      {confirmArchive && <ArchiveTaskDialog triggerRef={menuTrigger} disabled={!canArchive}
        onArchive={() => void mutateTask(task.taskId, { hidden: true })} onClose={() => setConfirmArchive(false)} />}
    </SwipeToArchive>
  );
});

function TaskGroup({ preferenceKey, label, accessibleName = label, description, tasks, showSpace = false, attention = false, groupedByStatus = false, compact = false, actions }: {
  label: string;
  preferenceKey?: string;
  accessibleName?: string;
  description?: string;
  tasks: TaskState[];
  showSpace?: boolean;
  attention?: boolean;
  groupedByStatus?: boolean;
  compact?: boolean;
  actions?: ReactNode;
}) {
  const [open, setOpen] = useState(() => {
    try { return !preferenceKey || localStorage.getItem(preferenceKey) !== "collapsed"; }
    catch { return true; }
  });
  const { rows, ref } = useTaskRowMotion(tasks, open);
  function toggle(next: boolean) {
    setOpen(next);
    if (!preferenceKey) return;
    try {
      if (next) localStorage.removeItem(preferenceKey);
      else localStorage.setItem(preferenceKey, "collapsed");
    } catch { /* Keep the header usable when storage is unavailable. */ }
  }
  if (!tasks.length) return null;
  return <CollectionGroup label={label} accessibleName={accessibleName} description={description}
    open={open} onOpenChange={toggle} count={tasks.length} contentRef={ref} attention={attention} actions={actions}>
    {rows.map(task => <InboxRow key={task.taskId} task={task} showSpace={showSpace} groupedByStatus={groupedByStatus} compact={compact} />)}
  </CollectionGroup>;
}

function SpaceTaskGroup({ repoId, tasks, compact, preferenceKey }: { preferenceKey?: string; repoId: string; tasks: TaskState[]; compact: boolean }) {
  const repos = useContext(ReposContext);
  const repo = repos.get(repoId);
  const name = repo?.name ?? "Unavailable Space";
  const qualifier = repo ? spaceQualifier(repo, repos) : undefined;
  const label = qualifier ? `${name} · ${qualifier}` : name;
  return <TaskGroup preferenceKey={preferenceKey} label={name} accessibleName={`${label} tasks`} description={qualifier} tasks={tasks} compact={compact}
    actions={repo && <>
      <IconButton aria-label={`Open Space ${label}`} title={`Open Space ${label}`}
        onClick={() => navigate(spacePath(repoId))}><FolderOpen /></IconButton>
      <IconButton aria-label={`New task in ${label}`} title={`New task in ${label}`}
        onClick={() => navigate(newTaskPath(repoId))}><Plus /></IconButton>
    </>} />;
}

export async function refreshCollection(inbox: Inbox, refreshSpaces: () => Promise<Repo[]>) {
  const [tasks, spaces] = await Promise.all([inbox.refresh(), refreshSpaces().then(() => true, () => false)]);
  return tasks && spaces;
}

export const InboxView = memo(function InboxView({ inbox, sessionSearch, repoId, backRef }: {
  inbox: Inbox; sessionSearch?: boolean; repoId?: string; backRef?: Ref<HTMLButtonElement>;
}) {
  const { tasks, conn, loading } = inbox;
  const mutations = useTaskMutations();
  const archiving = [...mutations.values()].some(change => change.hidden && change.pending);
  const navigation = useAppNavigation();
  const desktop = navigation?.desktop;
  const openSpaces = () => navigate(navigation?.spacesPath ?? "/spaces");
  // Project (repo) lookup for the cards. The task snapshot carries only repoId;
  // we join the human-friendly name client-side. If a task references a repo we
  // don't have yet (registered since the last fetch), refetch once — `tried`
  // bounds it to a single attempt per id so a deleted repo can't loop.
  const { repos, refresh, refreshing, loading: reposLoading, error: reposError, loaded: reposLoaded } = useRepos();
  const tried = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (reposLoading) return;
    const missing = tasks.filter((t) => !repos.has(t.repoId) && !tried.current.has(t.repoId));
    if (missing.length === 0) return;
    for (const t of missing) tried.current.add(t.repoId);
    void refresh().catch(() => {});
  }, [tasks, repos, refresh, reposLoading]);

  const space = repoId ? repos.get(repoId) : undefined;
  const scopeKey = sessionSearch ? sessionSearchScope : repoId ?? "all";
  const [grouping, setGrouping] = useStoredPreference(groupingPreference, readGrouping);
  const mobileHome = !repoId && !desktop;
  const mode = desktop ? (repoId ? "scoped" : "desktop") : (repoId ? "status" : grouping);
  const [query, setQuery] = useActionState(`inbox:${scopeKey}:query`, "");
  const [directory, setDirectory] = useActionState(`inbox:${scopeKey}:directory`, "all");
  const [statusFilter, setStatusFilter] = useActionState<TaskFilter>(`inbox:${scopeKey}:status`, "all");
  const searchInput = useRef<HTMLInputElement>(null);
  const field = { inputRef: searchInput, value: query, onChange: setQuery };
  const scoped = repoId ? tasks.filter(task => task.repoId === repoId) : tasks;
  const { result, panel } = useTaskSearch(scoped, repos, query, {
    status: statusFilter, onStatusChange: setStatusFilter,
    worktree: space && { repo: space, directory, onDirectoryChange: setDirectory },
  });
  const { rows: filtered, needle: search } = result;
  const groups = new Map<string, TaskState[]>();
  const { attention: attentionTasks, pinned: pinnedTasks, recent } = groupTasks(filtered, mode === "desktop");
  for (const task of recent) {
    let key = task.repoId;
    if (mode === "status") key = statusLabel(task.status, task.interrupted, task.sessionControl);
    if (mode === "scoped") key = GROUP_ORDER[taskPriority(task)];
    const group = groups.get(key) ?? [];
    group.push(task);
    groups.set(key, group);
  }
  attentionTasks.sort(compareTasks);
  pinnedTasks.sort(compareTasks);
  for (const group of groups.values()) {
    group.sort((a, b) => {
      if (mode === "space") {
        const priority = Number(needsResponse(b)) - Number(needsResponse(a));
        if (priority) return priority;
      }
      if (mode === "desktop" || mode === "space")
        return taskPriority(a) - taskPriority(b) || compareTasks(a, b);
      return compareTasks(a, b);
    });
  }
  // Establish the order from the full snapshot, not search/filter results. Keep
  // live updates from moving a Space under a pointer; new Spaces append.
  const [spaceOrder, setSpaceOrder] = useActionState<string[]>("inbox:space-order", []);
  useEffect(() => {
    if (repoId || loading) return;
    const ids = [...new Set(tasks.slice().sort((a, b) => taskPriority(a) - taskPriority(b) || compareTasks(a, b)).map(task => task.repoId))];
    const added = ids.filter(id => !spaceOrder.includes(id));
    if (added.length) setSpaceOrder([...spaceOrder, ...added]);
  }, [tasks, repoId, loading, spaceOrder, setSpaceOrder]);
  const groupOrder: readonly string[] = mode === "status" ? MOBILE_STATUS_ORDER : mode === "scoped" ? GROUP_ORDER : spaceOrder;
  const orderedGroups = [...groups].sort(([a], [b]) => groupOrder.indexOf(a) - groupOrder.indexOf(b));

  // Search results start open and never overwrite browsing preferences.
  const groupPreference = (group: string) => search ? undefined : `pref:task-group:${JSON.stringify([repoId, group])}`;
  const selectedName = space?.name ?? "Space";
  const missingSpace = !!repoId && reposLoaded && !space;
  const newTask = () => navigate(newTaskPath(repoId));

  return (
    <ReposContext.Provider value={repos}>
      <CollectionScreen grouped header={
        <AppBar backRef={backRef} title={repoId ? selectedName : desktop || sessionSearch ? "All tasks" : "Tasks"} back={!!repoId || desktop || sessionSearch}
          onBack={() => goBackTo(repoId ? (desktop ? "/all-spaces" : "/spaces") : "/")}
          conn={conn} notice={archiving && <p role="status"><Pending>Archiving task…</Pending></p>}>
          {mobileHome && !sessionSearch && <ToggleGroup type="single" variant="inline" aria-label="Group tasks by" value={grouping}
            onValueChange={value => { if (value === "status" || value === "space") setGrouping(value); }}>
            <ToggleGroupItem value="status">Status</ToggleGroupItem>
            <ToggleGroupItem value="space">Space</ToggleGroupItem>
          </ToggleGroup>}
          {!loading && <TaskFilters {...panel} />}
          {space ? <SpaceDetails key={space.id} repo={space} /> : desktop && <IconButton aria-label="Open Spaces" onClick={openSpaces}><Folder /></IconButton>}
        </AppBar>}
        desktop={!!desktop} {...field} label="Search tasks" clearLabel="Clear task search"
          placeholder="Search tasks" action={
            <Button type="button" size="icon-lg" className="size-12 shrink-0 rounded-full"
              aria-label="Dispatch new task" title="New task" onClick={newTask}
              disabled={!!repoId && (!space || reposLoading)}><Plus /></Button>
          }
        scrollKey={!loading && repos.size ? `inbox:${scopeKey}:${mode}:${directory}:${statusFilter}:${query}` : undefined}
        onRefresh={() => refreshCollection(inbox, refresh)}>
            <div data-testid="inbox-content" className="pb-4">
              {reposError && !(repoId && navigation?.desktopSidebar) && <LoadError busy={refreshing} className="mx-4 mt-3 w-auto" onRetry={() => void refresh().catch(() => {})}>{reposError}</LoadError>}
              {missingSpace && <Alert className="mx-4 mt-3 w-auto">This Space is no longer connected. Choose another Space to start a task.<Button variant="outline" onClick={openSpaces}>Open Spaces</Button></Alert>}
              <SearchResults result={result} search={field}
                summary={count => `${count} ${count === 1 ? "task" : "tasks"} found`}
                noMatches="No matching tasks" filterMiss="No tasks match these filters"
                pending={loading || inbox.refreshing} loaded={!loading} label="Loading tasks" error={inbox.error} className="mx-2 mt-2"
                retry={{ busy: inbox.refreshing, onRetry: () => void inbox.refresh() }}
                suppressEmpty={missingSpace || !!reposError}
                empty={<EmptyState icon={InboxIcon} title="No tasks yet" subtitle="Start a task and track it here." />} />
              {!!filtered.length && (
                <TaskTitleGroup tasks={filtered}>
                  <div key={JSON.stringify([repoId, mode, search])} className="mt-3 flex flex-col gap-1 max-md:first:mt-0 md:gap-3">
                    <TaskGroup preferenceKey={groupPreference("attention")} label="Needs you" tasks={attentionTasks} showSpace attention />
                    <TaskGroup preferenceKey={groupPreference("pinned")} label="Pinned" accessibleName="Pinned tasks" tasks={pinnedTasks} showSpace={!repoId} compact={!desktop} />
                    {orderedGroups.map(([key, group]) => {
                      if (mode === "space" || mode === "desktop")
                        return <SpaceTaskGroup key={key} preferenceKey={groupPreference(`space:${key}`)} repoId={key} tasks={group} compact={!desktop} />;
                      const statusKey = repoId && mode === "status" ? MOBILE_STATUS_KEYS[key] : key;
                      return <TaskGroup key={key} preferenceKey={groupPreference(`status:${statusKey}`)} label={mode === "scoped" ? statusSection(key as InboxStatus) : key}
                        tasks={group} showSpace={mobileHome} compact={!desktop} groupedByStatus />;
                    })}
                  </div>
                </TaskTitleGroup>
              )}
            </div>
      </CollectionScreen>
    </ReposContext.Provider>
  );
});
