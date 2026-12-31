import { useMemo, type ReactNode } from "react";
import type { TaskState } from "@palmagent/shared";
import { ChevronRight, FolderOpen, Plus } from "lucide-react";
import { DetailList } from "@/design-system/patterns/DetailList";
import { Disclosure, DisclosureContent, DisclosureTrigger } from "@/design-system/patterns/Disclosure";
import { LoadError, Status } from "@/design-system/patterns/Feedback";
import { SearchResults } from "@/design-system/patterns/SearchResults";
import { SessionEntry } from "@/design-system/product/SessionEntry";
import type { Sessions } from "@/design-system/product/SessionList";
import { TaskFilters, useTaskSearch, type TaskFilter } from "@/design-system/product/TaskFilters";
import { useActionState } from "../action-state";
import { useTaskGrouping, useTaskGroupOpen } from "../hooks/useTaskGrouping";
import { useTaskSpaces } from "../hooks/useTaskSpaces";
import { compareTasks, taskSections, type TaskSection } from "../lib/task-order";
import { sessionLabel, sessionQualifiers } from "../lib/task-title";
import { navigate } from "../router";
import { sessionSearchScope } from "../session-search";
import { newTaskPath, spaceLabel, spacePath } from "../space-context";
import { moveTaskPin, useTaskMutations } from "../task-mutations";
import { PinnedRows } from "./PinnedNavigation";
import type { useSessionSwitching } from "./SessionNavigation";
import { TaskTitleGroup } from "./TaskTitle";
import { Button, IconButton } from "./ui/button";
import { SearchField } from "./ui/search-field";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group";

const pageSize = 40;
function BrowserGroup({ section, name, connected, activeId, searching, children }: {
  section: TaskSection; name: string; connected: boolean; activeId?: string; searching: boolean;
  children(rows: TaskState[]): ReactNode;
}) {
  const { tasks, repoId, key, kind } = section;
  const [open, setOpen] = useTaskGroupOpen(searching ? undefined : "pref:desktop-task-group:" + key);
  const [limit, setLimit] = useActionState("navigation:limit:" + key, pageSize);
  const visible = kind === "pinned" || kind === "attention" ? tasks : tasks.slice(0, limit);
  const selected = activeId && !searching ? tasks.find(task => task.taskId === activeId) : undefined;
  const rows = selected && !visible.includes(selected) ? [selected, ...visible] : visible;
  return <Disclosure asChild open={open} onOpenChange={setOpen}>
    <section aria-label={name} className="px-2 pt-2">
      <div className="sticky top-0 z-(--pds-layer-sticky) flex items-center bg-[color-mix(in_srgb,var(--card)_60%,var(--background))]">
        <h2 className="min-w-0 flex-1">
          <DisclosureTrigger asChild>
            <Button variant="ghost" size="sm" title={name} className="w-full justify-start gap-1.5 px-1 font-semibold text-foreground aria-expanded:bg-transparent aria-expanded:hover:bg-muted">
              <ChevronRight className="size-3.5 text-muted-foreground group-aria-expanded/button:rotate-90" />
              <span className="truncate">{name}</span>
              <span className="shrink-0 text-xs font-normal tabular-nums text-muted-foreground">{tasks.length}</span>
            </Button>
          </DisclosureTrigger>
        </h2>
        {repoId && connected && <>
          <IconButton size="sm" aria-label={`Open Space ${name}`} title="Open Space"
            onClick={() => navigate(spacePath(repoId))}><FolderOpen /></IconButton>
          <IconButton size="sm" aria-label={`New task in ${name}`} title="New task"
            onClick={() => navigate(newTaskPath(repoId))}><Plus /></IconButton>
        </>}
      </div>
      <DisclosureContent className={kind === "space" ? undefined : "[&_[data-navigation-entry]]:pl-4"}>
        {children(rows)}
        {rows.length < tasks.length && <Button variant="ghost" size="sm" className="mx-2"
          onClick={() => setLimit(limit + pageSize)}>Show more</Button>}
      </DisclosureContent>
    </section>
  </Disclosure>;
}

type Props = Pick<Sessions, "activeId" | "actions" | "loading" | "error" | "retry"> & {
  tasks: TaskState[]; switching: ReturnType<typeof useSessionSwitching>; sessionSearch?: boolean;
};

export function TaskBrowser({ switching, tasks, activeId, actions, loading, error, retry, sessionSearch }: Props) {
  const { repos, refresh, refreshing, reposError, spaceOrder } = useTaskSpaces(tasks, loading);
  const [grouping, setGrouping] = useTaskGrouping("desktop");
  const scope = sessionSearch ? sessionSearchScope : "all";
  const [query, setQuery] = useActionState(`inbox:${scope}:query`, "");
  const [status, setStatus] = useActionState<TaskFilter>(`inbox:${scope}:status`, "all");
  const [expanded, setExpanded] = useActionState("navigation:search-all", false);
  const searchAll = !!query.trim() && (expanded || !!sessionSearch);
  const includeArchived = status === "archived" || searchAll;
  const searchable = useMemo(() => includeArchived ? tasks : tasks.filter(task => task.status !== "archived"), [tasks, includeArchived]);
  const { result, panel } = useTaskSearch(searchable, repos, query, { status, onStatusChange: setStatus });
  const { rows, needle } = result;
  const sections = taskSections(rows, repos, grouping, spaceOrder, { filtered: false, prioritizeResponses: true });
  const commonSpace = needle && rows.length > 1 && rows.every(task => task.repoId === rows[0].repoId)
    ? repos.get(rows[0].repoId) : undefined;
  const details = sessionQualifiers(rows, repos, !commonSpace);
  const mutations = useTaskMutations();
  const allPins = tasks.filter(task => task.pinnedAt !== undefined && task.status !== "archived").sort(compareTasks);
  const changeQuery = (value: string) => {
    setQuery(value);
    if (!value.trim()) setExpanded(false);
  };
  const header = <div className="flex shrink-0 flex-col gap-2 px-2 pb-1">
    <div className="flex items-center gap-1">
      <SearchField compact shortcut inputRef={switching.input} label="Search sessions" placeholder="Search tasks"
        clearLabel="Clear session search" className="min-w-0 flex-1" value={query} onChange={changeQuery} />
      <TaskFilters {...panel} unarchived={!searchAll} />
    </div>
    <ToggleGroup type="single" aria-label="Group tasks by" value={grouping}
      onValueChange={value => { if (value === "status" || value === "space") setGrouping(value); }}>
      <ToggleGroupItem value="status">Status</ToggleGroupItem>
      <ToggleGroupItem value="space">Space</ToggleGroupItem>
    </ToggleGroup>
  </div>;
  return <DetailList ref={switching.list} grouped stickyGroups openOnRight wrapDown header={header}
    scrollKey={loading ? undefined : JSON.stringify(["tasks", grouping, status, includeArchived, needle])}
    activeId={loading || needle ? undefined : activeId} onCancel={() => { changeQuery(""); switching.cancel(); }}>
    {reposError && <LoadError busy={refreshing} className="mx-2 w-auto" onRetry={() => void refresh().catch(() => {})}>{reposError}</LoadError>}
    <SearchResults compact result={result} label="Loading sessions" pending={loading || !!retry?.busy} loaded={!loading}
      error={error} retry={retry} noMatches="No matching sessions" filterMiss="No tasks match these filters"
      expand={!includeArchived && status === "all" ? { label: "Search all tasks", onSelect: () => {
        setExpanded(true);
        switching.input.current?.focus();
      } } : undefined}
      empty={<Status className="px-5 py-2">Your tasks will appear here.</Status>} />
    <TaskTitleGroup tasks={rows}>
      {sections.map(section => {
        const name = section.repoId ? spaceLabel(section.repoId, repos)
          : commonSpace ? section.label + " · " + spaceLabel(commonSpace.id, repos) : section.label;
        return <BrowserGroup key={JSON.stringify([section.key, needle, status])} section={section} name={name}
          connected={!!section.repoId && repos.has(section.repoId)} activeId={activeId} searching={!!needle || status !== "all"}>
          {items => section.kind === "pinned" && !needle && status === "all"
            ? <PinnedRows actions={actions} tasks={items} allPins={allPins} repos={repos} details={details}
                activeId={activeId} onNavigate={switching.openSession} movePin={moveTaskPin}
                busy={allPins.some(task => mutations.get(task.taskId)?.pending)} />
            : items.map(task => <SessionEntry key={task.taskId} task={task} repos={repos}
                actions={actions(task, sessionLabel(task, details.get(task.taskId)))}
                current={task.taskId === activeId} detail={details.get(task.taskId)} labelLines={needle ? 2 : undefined}
                leadingStatus={section.kind === "space"} showSpace={!commonSpace && section.showSpace} pinnedGroup={section.kind === "pinned"}
                onClick={event => switching.openSession(task.taskId, event.detail === 0)} />)}
        </BrowserGroup>;
      })}
    </TaskTitleGroup>
  </DetailList>;
}
