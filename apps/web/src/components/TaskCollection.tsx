import { OpenOverlayItem } from "@/shared/ui/patterns/ActionMenu";
import { TaskTitleGroup } from "./TaskTitle";
import { LoadError } from "@/shared/ui/patterns/Feedback";
import { SearchResults } from "@/shared/ui/patterns/SearchResults";
import { CollectionGroup, CollectionScreen } from "@/design-system/screens/CollectionScreen";
import { TaskRow } from "@/design-system/product/TaskRow";
import { Pending } from "@/shared/ui/spinner";
import { mutateTask, useTaskMutations } from "@/task-mutations";
import { useTaskRowMotion } from "@/hooks/useTaskRowMotion";
import type { Repo, TaskState } from "@palmagent/shared";
import { Archive, Inbox as InboxIcon, FolderOpen, GitPullRequest, Plus } from "lucide-react";
import { createContext, memo, useContext, useRef, useState, type ReactNode } from "react";

import { Button, IconButton } from "@/shared/ui/button";
import { useTaskGroupOpen } from "@/hooks/useTaskGroupOpen";
import { canArchiveTask, taskSections, type TaskSection } from "@/lib/task-order";
import { sessionLabel, sessionQualifiers } from "@/lib/task-title";
import { refreshCollection, type Inbox } from "@/hooks/useInbox";
import { useTaskSpaces } from "@/hooks/useTaskSpaces";

import { navigate } from "@/router";
import { useAppNavigation } from "@/navigation-context";
import { TaskFilters, useTaskSearch } from "@/design-system/product/TaskFilters";
import { useActionState } from "@/action-state";
import { useTaskSearchState } from "@/session-search";
import { Alert } from "@/shared/ui/alert";
import { EmptyState } from "./EmptyState";
import { PrChip, PrSheet } from "./PrChip";
import { SessionActionsMenu } from "./SessionActionsMenu";
import { ArchiveTaskDialog } from "./ArchiveTaskDialog";
import { SwipeToArchive } from "./SwipeToArchive";
import { DropdownMenuItem } from "@/shared/ui/dropdown-menu";
import { newTaskPath, spaceLabel, spacePath, spaceQualifier } from "@/space-context";

// Resolve Space group headings from the shared repository snapshot.
const ReposContext = createContext<Map<string, Repo>>(new Map());

const CollectionRow = memo(function CollectionRow({ task, showSpace, compact, hideStatus, detail }: {
  task: TaskState; showSpace: boolean; compact: boolean; hideStatus: boolean; detail?: string[];
}) {
  const repos = useContext(ReposContext);
  const space = showSpace ? spaceLabel(task.repoId, repos) : undefined;
  const subject = sessionLabel(task, detail);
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
      <TaskRow task={task} space={space} detail={detail} compact={compact} hideStatus={hideStatus}
        onOpen={() => navigate(`/task/${encodeURIComponent(task.taskId)}`, { resumeReading: true })}
        related={!!prs?.length && <PrChip prs={prs} subtle />}
        actions={
          <SessionActionsMenu deferMount task={task} label={`Actions for ${subject}`} triggerRef={menuTrigger} lifecycle={
            <OpenOverlayItem disabled={!canArchive} onOpen={requestArchive}><Archive />Archive</OpenOverlayItem>
          }>
            {compact && !!prs?.length && (singlePr
              ? <DropdownMenuItem asChild><a href={singlePr.url} target="_blank" rel="noreferrer"><GitPullRequest />PR #{singlePr.number}</a></DropdownMenuItem>
              : <OpenOverlayItem onOpen={() => setPrsOpen(true)}><GitPullRequest />Pull requests ({prs.length})</OpenOverlayItem>)}
          </SessionActionsMenu>
        } />
      {prsOpen && prs && <PrSheet prs={prs} open={prsOpen} onOpenChange={setPrsOpen} returnFocus={menuTrigger} />}
      {confirmArchive && <ArchiveTaskDialog subject={subject} triggerRef={menuTrigger} disabled={!canArchive}
        onArchive={() => void mutateTask(task.taskId, { hidden: true })} onClose={() => setConfirmArchive(false)} />}
    </SwipeToArchive>
  );
});

function TaskGroup({ section, details, preferenceKey, compact }: {
  section: TaskSection; details: Map<string, string[]>; preferenceKey?: string; compact: boolean;
}) {
  const { tasks, showSpace, label, repoId, kind, hideStatus } = section;
  const [open, setOpen] = useTaskGroupOpen(preferenceKey);
  const { rows, ref } = useTaskRowMotion(tasks, open || kind === "flat");
  const repos = useContext(ReposContext);
  const repo = repoId ? repos.get(repoId) : undefined;
  const description = repo && spaceQualifier(repo, repos);
  const name = description ? label + " · " + description : label;
  const accessibleName = repoId || kind === "pinned" ? name + " tasks" : name;
  return <CollectionGroup label={label} accessibleName={accessibleName} description={description}
    open={open} onOpenChange={setOpen} count={tasks.length} contentRef={ref} kind={kind}
    actions={repo && <>
      <IconButton aria-label={`Open Space ${name}`} title={`Open Space ${name}`}
        onClick={() => navigate(spacePath(repo.id))}><FolderOpen /></IconButton>
      <IconButton aria-label={`New task in ${name}`} title={`New task in ${name}`}
        onClick={() => navigate(newTaskPath(repo.id))}><Plus /></IconButton>
    </>}>
    {rows.map(task => <CollectionRow key={task.taskId} task={task} detail={details.get(task.taskId)} showSpace={showSpace}
      hideStatus={hideStatus} compact={compact} />)}
  </CollectionGroup>;
}

export function TaskCollection({ inbox, repoId, scopeKey = repoId ?? "all", grouping = "status", header }: {
  inbox: Inbox;
  repoId?: string;
  scopeKey?: string;
  grouping?: "status" | "space";
  header(filters: ReactNode, notice: ReactNode): ReactNode;
}) {
  const { tasks, loading } = inbox;
  const mutations = useTaskMutations();
  const archiving = [...mutations.values()].some(change => change.hidden && change.pending);
  const navigation = useAppNavigation();
  const desktop = navigation?.desktop;
  const openSpaces = () => navigate(navigation?.spacesPath ?? "/spaces");
  const { repos, refresh, refreshing, reposLoading, reposError, reposLoaded, spaceOrder } = useTaskSpaces(tasks, loading, repoId);
  const space = repoId ? repos.get(repoId) : undefined;
  const { query, setQuery, status, setStatus } = useTaskSearchState(scopeKey);
  const [directory, setDirectory] = useActionState(`inbox:${scopeKey}:directory`, "all");
  const searchInput = useRef<HTMLInputElement>(null);
  const field = { inputRef: searchInput, value: query, onChange: setQuery };
  const scoped = repoId ? tasks.filter(task => task.repoId === repoId) : tasks;
  const { result, panel } = useTaskSearch(scoped, repos, query, {
    status, onStatusChange: setStatus,
    worktree: space && { repo: space, directory, onDirectoryChange: setDirectory },
  });
  const { rows: filtered, needle: search } = result;
  // A confirmation loses the group heading. Resolve names across the entire result.
  const details = sessionQualifiers(filtered, repos, !repoId);
  const sections = taskSections(filtered, repos, grouping, spaceOrder, { filtered: status !== "all", scoped: !!repoId });
  // Search results start open and never overwrite browsing preferences.
  const groupPreference = (group: string) => search ? undefined : `pref:task-group:${JSON.stringify([repoId, group])}`;
  const missingSpace = !!repoId && reposLoaded && !space;
  const newTask = () => navigate(newTaskPath(repoId));

  return (
    <ReposContext.Provider value={repos}>
      <CollectionScreen grouped header={header(
        !loading && <TaskFilters {...panel} />,
        archiving && <p role="status"><Pending>Archiving task…</Pending></p>,
      )}
        desktop={!!desktop} {...field} label="Search tasks" clearLabel="Clear task search"
        placeholder="Search tasks" action={
          <IconButton variant="default" className="size-12 shrink-0 rounded-full"
            aria-label="Dispatch new task" title="New task" onClick={newTask}
            disabled={!!repoId && (!space || reposLoading)}><Plus /></IconButton>
        }
        scrollKey={!loading && repos.size ? `inbox:${scopeKey}:${grouping}:${directory}:${status}:${query}` : undefined}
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
              <div key={JSON.stringify([repoId, grouping, search])} className="mt-3 flex flex-col gap-1 max-md:first:mt-0 md:gap-3">
                {sections.map(section => <TaskGroup key={section.key} section={section} details={details}
                  preferenceKey={groupPreference(section.key)} compact={!desktop} />)}
              </div>
            </TaskTitleGroup>
          )}
        </div>
      </CollectionScreen>
    </ReposContext.Provider>
  );
}
