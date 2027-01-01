import { type ComponentType, type ReactNode, type RefObject, useMemo } from "react";
import type { Repo, TaskState } from "@palmagent/shared";
import { TaskTitleGroup } from "@/components/TaskTitle";
import { NavigationList, NavigationSection } from "@/shared/ui/patterns/Navigation";
import { SearchField } from "@/shared/ui/search-field";
import { Button } from "@/shared/ui/button";
import { spaceLabel, taskMatcher } from "@/space-context";
import { compareTasks } from "@/lib/task-order";
import { Status, type Retry } from "@/shared/ui/patterns/Feedback";
import { searchCollection, SearchResults } from "@/shared/ui/patterns/SearchResults";
import { DetailList } from "@/shared/ui/patterns/DetailList";
import { sessionLabel, sessionQualifiers } from "@/lib/task-title";
import { SessionEntry } from "./SessionEntry";

type SessionActions = (task: TaskState, subject: string, ordering?: ReactNode) => ReactNode;

export type PinnedGroupProps = {
  actions: SessionActions;
  allPins: TaskState[]; repos: Map<string, Repo>; drawer?: boolean; details: Map<string, string[]>;
  tasks: TaskState[]; activeId?: string; onNavigate: (id: string, keyboard: boolean) => void;
};

export type Sessions = {
  PinnedGroup?: ComponentType<PinnedGroupProps>; actions: SessionActions;
  attention: TaskState[]; pinned: TaskState[]; recent: TaskState[]; activeId?: string; repos: Map<string, Repo>; loading: boolean; error?: string; retry?: Retry;
};

export function SessionRows({ PinnedGroup, actions, attention, pinned, recent, activeId, repos, loading, error, retry, onNavigate, limit, query = "", onSearchAll, onMore, drawer }: Sessions & {
  onNavigate: (id: string, keyboard: boolean) => void; limit: number; drawer?: boolean; query?: string; onSearchAll?(query: string): void; onMore?: () => void;
}) {
  const groups = useMemo(() => [...attention, ...pinned, ...recent], [attention, pinned, recent]);
  const result = useMemo(() => searchCollection(groups, query, taskMatcher(repos)),
    [groups, query, repos]);
  const { needle } = result;
  const matches = needle ? result.rows : recent;
  const commonSpace = needle && matches.length > 1 && matches.every(task => task.repoId === matches[0].repoId)
    ? repos.get(matches[0].repoId) : undefined;
  const details = useMemo(() => sessionQualifiers(needle ? result.rows : groups, repos, !commonSpace),
    [groups, repos, result.rows, needle, commonSpace]);
  // Manual ordering includes pins temporarily displayed in Needs you.
  const allPins = useMemo(() => pinned.concat(attention.filter(task => task.pinnedAt !== undefined)).sort(compareTasks), [pinned, attention]);
  const visible = matches.slice(0, limit);
  const selected = activeId && !needle ? recent.find(task => task.taskId === activeId) : undefined;
  const entries = (tasks: TaskState[]) => tasks.map(task => (
    <SessionEntry key={task.taskId} task={task} repos={repos} drawer={drawer} actions={actions(task, sessionLabel(task, details.get(task.taskId)))}
      current={task.taskId === activeId} labelLines={needle ? 2 : undefined} showSpace={!commonSpace} detail={details.get(task.taskId)}
      onClick={event => onNavigate(task.taskId, event.detail === 0)} />
  ));
  return <TaskTitleGroup tasks={groups}>
    <SearchResults compact result={result} label="Loading sessions" pending={loading || !!retry?.busy} loaded={!loading}
      error={error} retry={retry} noMatches="No matching sessions"
      expand={onSearchAll && { label: "Search all tasks", onSelect: onSearchAll }}
      empty={<Status className="px-5 py-2">Your tasks will appear here.</Status>} />
    {needle ? visible.length > 0 && <NavigationSection accessibleName="Results"
      title={commonSpace ? "Results · " + spaceLabel(commonSpace.id, repos) : "Results"}>{entries(visible)}</NavigationSection> : <>
      {attention.length > 0 && <NavigationSection title="Needs you">{entries(attention)}</NavigationSection>}
      {PinnedGroup ? <PinnedGroup actions={actions} tasks={pinned} allPins={allPins} repos={repos} drawer={drawer} details={details} activeId={activeId} onNavigate={onNavigate} />
        : pinned.length > 0 && <NavigationSection title="Pinned">{entries(pinned)}</NavigationSection>}
      {selected && !visible.includes(selected) && <NavigationSection title="Current">{entries([selected])}</NavigationSection>}
      {visible.length > 0 && <NavigationSection title="Recent tasks">{entries(visible)}</NavigationSection>}
    </>}
    {onMore && matches.length > limit && <Button variant="ghost" size="sm" className="mx-3" onClick={onMore}>Show more</Button>}
  </TaskTitleGroup>;
}

// The host owns routing, draft focus and query persistence. Search and keyboard
// navigation have one scope, with the actual rows in a separate scrollport.
export function SessionList({ listRef, input, onNavigate, onCancel, query, onChange, limit = Infinity,
  onMore, onSearchAll, shortcut, drawer, destinations, ...sessions }: Sessions & {
  listRef?: RefObject<HTMLDivElement | null>; input: RefObject<HTMLInputElement | null>; query: string; onChange(value: string): void;
  onNavigate(id: string, keyboard: boolean): void; onCancel?(): void; drawer?: boolean; destinations?: ReactNode;
  limit?: number; onMore?(): void; onSearchAll?(query: string): void; shortcut?: boolean;
}) {
  const needle = query.trim().toLocaleLowerCase();
  const { activeId, loading } = sessions;
  const header = <SearchField inputRef={input} label="Search sessions" placeholder="Search active tasks"
    clearLabel="Clear session search" value={query} onChange={onChange} compact shortcut={shortcut}
    className={drawer ? "mx-3 mb-2" : "mx-2 mb-1 shrink-0"} />;
  const rows = <SessionRows {...sessions} drawer={drawer} limit={limit} query={query}
    onNavigate={onNavigate} onMore={onMore} onSearchAll={onSearchAll} />;
  if (drawer) return <NavigationList>
    {header}
    {!needle && destinations && <>{destinations}<div className="mx-5 border-t border-border" /></>}
    {rows}
  </NavigationList>;
  return <DetailList ref={listRef} openOnRight={shortcut} grouped scrollKey={loading ? undefined : "sessions:" + needle}
    activeId={loading || needle ? undefined : activeId} header={header} onCancel={() => { onChange(""); onCancel?.(); }}>
    {rows}
  </DetailList>;
}
