import { ListState, LoadError } from "@/design-system/patterns/ViewState";
import { FloatingSearch } from "@/design-system/patterns/FloatingSearch";
import { Page } from "@/design-system/patterns/Page";
import { TaskRow } from "@/design-system/product/TaskRow";
import { Pending } from "@/components/ui/spinner";
import { mutateTask, useTaskMutations } from "../task-mutations";
import { useTaskRowMotion } from "../hooks/useTaskRowMotion";
import { useToastObstacle } from "../hooks/useToastObstacle";
import { isActiveTaskStatus, type Repo, type TaskState, type TaskStatus } from "@palmagent/shared";
import { Archive, ChevronRight, Inbox as InboxIcon, Search, Folder, FolderOpen, GitPullRequest, Plus } from "lucide-react";
import { createContext, memo, useContext, useEffect, useRef, useState, type ReactNode } from "react";

import { Button, IconButton } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group";
import { useStoredPreference } from "../hooks/useStoredPreference";
import { cn } from "@/lib/utils";
import { compareTasks, groupTasks, matchesTask, needsResponse } from "@/lib/task-order";
import { taskTitle } from "@/lib/task-title";
import { statusLabel, statusSection } from "@/lib/status";
import type { ConnState } from "../hooks/useInbox";
import { useRepos } from "../hooks/useRepos";

import { goBackTo, navigate } from "../router";
import { useAppNavigation } from "./AppNavigation";
import { AppBar, ReconnectStatus } from "./AppShell";
import { SpaceDetails, TaskFilterChips, TaskFilters, taskFilterDirectories, type TaskFilter } from "./SpaceTools";
import { useActionState } from "../action-state";
import { sessionSearchScope } from "../session-search";
import { Alert } from "./ui/alert";
import { EmptyState } from "./EmptyState";
import { PrChip, PrSheet } from "./PrChip";
import { PullToRefresh } from "./PullToRefresh";
import { SessionActionsMenu } from "./SessionActionsMenu";
import { ArchiveTaskDialog } from "./ArchiveTaskDialog";
import { SwipeToArchive } from "./SwipeToArchive";
import { DropdownMenuItem } from "./ui/dropdown-menu";
import { newTaskPath, spacePath, spaceQualifier, taskDirectoryFor } from "../space-context";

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
  const canArchive = !pending && !isActiveTaskStatus(task.status) && task.status !== "archived"
    && (!task.sessionControl || task.sessionControl.owner === "palmagent"
      || task.sessionControl.owner === "shared" && task.sessionControl.connection === "connected")
    && task.messageQueue?.compaction?.status !== "running";
  const [confirmArchive, setConfirmArchive] = useState(false);
  const requestArchive = () => setConfirmArchive(true);
  return (
    <SwipeToArchive disabled={!canArchive || confirmArchive} onArchive={requestArchive}>
      <TaskRow task={task} space={spaceLabel} compact={compact} groupedByStatus={groupedByStatus}
        onOpen={() => navigate(`/task/${encodeURIComponent(task.taskId)}`)}
        related={!!prs?.length && <PrChip prs={prs} subtle />}
        actions={
          <SessionActionsMenu deferMount task={task} label={`Actions for ${taskTitle(task)}`} triggerRef={menuTrigger} restoreFocus={!prsOpen && !confirmArchive} lifecycle={
            <DropdownMenuItem disabled={!canArchive} onSelect={requestArchive}><Archive />Archive</DropdownMenuItem>
          }>
            {compact && !!prs?.length && (singlePr
              ? <DropdownMenuItem asChild><a href={singlePr.url} target="_blank" rel="noreferrer"><GitPullRequest />PR #{singlePr.number}</a></DropdownMenuItem>
              : <DropdownMenuItem onSelect={() => setPrsOpen(true)}><GitPullRequest />Pull requests ({prs.length})</DropdownMenuItem>)}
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
  return <Collapsible asChild open={open} onOpenChange={toggle}>
    <section aria-label={accessibleName} className="overflow-clip border-t bg-card last:border-b md:mx-4 md:rounded-2xl md:border">
      <div className="sticky top-[var(--dock-top,0px)] z-10 flex items-center bg-muted">
        <h2 className="min-w-0 flex-1">
          <CollapsibleTrigger asChild>
            <Button variant="ghost" className="h-auto min-h-11 w-full justify-start rounded-none px-4 py-1 text-left">
              <ChevronRight aria-hidden="true" className="text-muted-foreground group-aria-expanded/button:rotate-90" />
              {attention && <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-warning" />}
              <span className="min-w-0">
                <span className="flex items-center gap-1.5">
                  <span className="truncate">{label}</span>
                  <span className="shrink-0 text-muted-foreground">· {tasks.length}</span>
                </span>
                {description && <span className="block truncate text-xs font-normal text-muted-foreground">{description}</span>}
              </span>
            </Button>
          </CollapsibleTrigger>
        </h2>
        {actions && <div className="flex shrink-0 items-center gap-1 pr-2">{actions}</div>}
      </div>
      <CollapsibleContent ref={ref} className="divide-y divide-border/60 border-t">
        {rows.map(task => <InboxRow key={task.taskId} task={task} showSpace={showSpace} groupedByStatus={groupedByStatus} compact={compact} />)}
      </CollapsibleContent>
    </section>
  </Collapsible>;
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

export const InboxView = memo(function InboxView({
  tasks,
  conn,
  loading,
  onRefresh,
  sessionSearch,
  repoId,
}: {
  tasks: TaskState[];
  conn: ConnState;
  loading?: boolean;
  onRefresh: () => Promise<void>;
  sessionSearch?: boolean;
  repoId?: string;
}) {
  const mutations = useTaskMutations();
  const archiving = [...mutations.values()].some(change => change.hidden && change.pending);
  const groupingObstacle = useToastObstacle();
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
  const search = query.trim().toLocaleLowerCase();
  const scoped = repoId ? tasks.filter(task => task.repoId === repoId) : tasks;
  const filterTrigger = useRef<HTMLButtonElement>(null);
  const filters = {
    trigger: filterTrigger, repo: space, directories: taskFilterDirectories(space, repos, scoped, directory),
    directory, onDirectoryChange: setDirectory, status: statusFilter, onStatusChange: setStatusFilter,
  };
  const filtered = scoped.filter(task =>
    (!repoId || directory === "all" || taskDirectoryFor(task, repos) === directory)
    && (statusFilter === "all" || (statusFilter === "local" ? task.sessionControl && (task.sessionControl.owner === "local" || task.sessionControl.owner === "returning") : task.status === statusFilter))
    && matchesTask(task, repos, search));
  const clearSearch = () => { setQuery(""); searchInput.current?.focus(); };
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
      <Page width="list">
        <AppBar title={repoId ? selectedName : desktop ? "All tasks" : "Tasks"} back={!!repoId || desktop}
          onBack={() => goBackTo(repoId ? (desktop ? "/all-spaces" : "/spaces") : "/")}
          conn={mobileHome ? undefined : conn}>
          {!loading && <TaskFilters {...filters} />}
          {space ? <SpaceDetails key={space.id} repo={space} /> : desktop && <IconButton aria-label="Open Spaces" onClick={openSpaces}><Folder /></IconButton>}
        </AppBar>
        {mobileHome && <ReconnectStatus conn={conn} className="px-4 pb-2" />}
        {archiving && <p role="status" className="px-4 py-2 text-xs text-muted-foreground"><Pending>Archiving task…</Pending></p>}
        <FloatingSearch desktop={!!desktop} inputRef={searchInput} label="Search tasks" clearLabel="Clear task search"
          placeholder={repoId ? `Search tasks in ${selectedName}…` : "Search all tasks…"} value={query} onChange={setQuery} action={
            <Button type="button" size="icon-lg" className="size-12 shrink-0 rounded-full"
              aria-label="Dispatch new task" title="New task" onClick={newTask}
              disabled={!!repoId && (!space || reposLoading)}><Plus /></Button>
          }>
          <PullToRefresh scrollKey={!loading && repos.size ? `inbox:${scopeKey}:${mode}:${directory}:${statusFilter}:${query}` : undefined}
            className={cn("dock-scroll min-h-0 min-w-0 flex-1 [--sticky-height:3.5rem]",
              mobileHome && "[--grouping-height:4rem]")}
            onRefresh={async () => { await Promise.all([onRefresh(), refresh()]); }}>
            <div data-testid="inbox-content" className={mobileHome ? "pb-16" : "pb-4"}>
              {reposError && <LoadError busy={refreshing} className="mx-4 mt-3 w-auto" onRetry={() => void refresh().catch(() => {})}>{reposError}</LoadError>}
              {missingSpace && <Alert className="mx-4 mt-3 w-auto">This Space is no longer connected. Choose another Space to start a task.<Button variant="outline" onClick={openSpaces}>Open Spaces</Button></Alert>}
              {!loading && (search || statusFilter !== "all" || (repoId && directory !== "all")) && <div className="flex flex-col gap-2 px-4 pt-2">
                <TaskFilterChips {...filters} />
                <p role="status" className="text-xs text-muted-foreground">{filtered.length} {filtered.length === 1 ? "task" : "tasks"} found</p>
              </div>}
              <ListState loading={!!loading} label="Loading tasks" hasRows={!!filtered.length}
                empty={!missingSpace && !reposError &&
                  <EmptyState
                    icon={search ? Search : InboxIcon}
                    title={search ? "No matching tasks" : directory !== "all" || statusFilter !== "all" ? "No tasks match these filters" : "No tasks yet"}
                    subtitle={search ? "Try a title, prompt, Space, or agent name." : "Start a task and track it here."}
                    action={search ? { label: "Clear search", onClick: clearSearch } : directory !== "all" || statusFilter !== "all" ? { label: "Clear filters", onClick: () => { setDirectory("all"); setStatusFilter("all"); } } : undefined}
                  />} />
              {!!filtered.length && (
                <div key={JSON.stringify([repoId, mode, search])} className="mt-3 flex flex-col max-md:first:mt-0 md:gap-3">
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
              )}
            </div>
          </PullToRefresh>
          {mobileHome && <ToggleGroup ref={groupingObstacle} type="single" variant="floating" aria-label="Group tasks by"
            className="task-grouping absolute bottom-[calc(0.25rem+var(--dock-bottom,0px))] left-1/2 z-20 h-10 -translate-x-1/2 items-center" value={grouping}
            onValueChange={value => { if (value === "status" || value === "space") setGrouping(value); }}>
            <ToggleGroupItem value="status" className="min-w-15 border-y-4 border-transparent bg-clip-padding px-2">Status</ToggleGroupItem>
            <ToggleGroupItem value="space" className="min-w-15 border-y-4 border-transparent bg-clip-padding px-2">Space</ToggleGroupItem>
          </ToggleGroup>}
        </FloatingSearch>
      </Page>
    </ReposContext.Provider>
  );
});
