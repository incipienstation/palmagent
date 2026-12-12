import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Repo, TaskState } from "@palmagent/shared";
import { Pin, Search } from "lucide-react";
import { useActionState } from "../action-state";
import { openAllTasks, sessionQueryKey } from "../session-search";
import { useListPosition } from "../hooks/useListPosition";
import { compareTasks, matchesTask, needsResponse } from "../lib/task-order";
import { sessionDescription, sessionQualifiers, SessionIcon, SessionLabel } from "./SessionIcon";
import { navigate } from "../router";
import { NavigationEntry, NavigationList, NavigationSection } from "./NavigationSection";
import { SearchField } from "./SearchField";
import { PinnedNavigation } from "./PinnedNavigation";
import { Button } from "./ui/button";
import { ScrollArea } from "./ui/scroll-area";
import { Pending } from "./ui/spinner";

const pageSize = 40;

// A shortcut can reveal a closed sidebar for one selection without writing the preference.
export function useSessionSwitching(enabled: boolean, docked: boolean, activeId?: string) {
  const [temporary, setTemporary] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const focusTask = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled) {
      setTemporary(false);
      returnFocus.current = null;
      return;
    }
    const shortcut = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.altKey || event.shiftKey
        || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
      if (document.querySelector('[aria-modal="true"],[role="dialog"][data-state="open"],[role="menu"],[role="listbox"]')
        || input.current?.closest('[aria-hidden="true"],[inert]')) return;
      event.preventDefault();
      const active = document.activeElement;
      if (active instanceof HTMLElement && !active.closest("[data-app-navigation]")) returnFocus.current = active;
      if (input.current) input.current.select();
      else setTemporary(true);
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [enabled]);
  useLayoutEffect(() => {
    if (temporary) input.current?.select();
  }, [temporary]);
  useLayoutEffect(() => {
    if (enabled && activeId && focusTask.current === activeId) {
      document.getElementById("task-compose-" + activeId)?.focus({ preventScroll: true });
    }
    focusTask.current = null;
  }, [enabled, activeId]);

  const cancel = () => {
    setTemporary(false);
    if (returnFocus.current?.isConnected) returnFocus.current.focus({ preventScroll: true });
    else if (docked) input.current?.focus();
    returnFocus.current = null;
  };
  const openSession = (id: string, keyboard: boolean) => {
    setTemporary(false);
    returnFocus.current = null;
    if (keyboard && activeId === id) document.getElementById("task-compose-" + id)?.focus({ preventScroll: true });
    else if (keyboard) focusTask.current = id;
    navigate("/task/" + encodeURIComponent(id));
  };
  return { input, temporary: enabled && temporary, cancel, openSession };
}

type Sessions = {
  attention: TaskState[]; pinned: TaskState[]; recent: TaskState[]; activeId?: string; repos: Map<string, Repo>; loading: boolean;
};

function SessionRows({ attention, pinned, recent, activeId, repos, loading, onNavigate, limit, needle, onMore, drawer }: Sessions & {
  onNavigate: (id: string, keyboard: boolean) => void; limit: number; drawer?: boolean; needle?: string; onMore?: () => void;
}) {
  const groups = useMemo(() => [...attention, ...pinned, ...recent], [attention, pinned, recent]);
  const details = useMemo(() => sessionQualifiers(groups, repos), [groups, repos]);
  const matches = useMemo(() => needle ? groups.filter(task => matchesTask(task, repos, needle)) : recent,
    [groups, recent, needle, repos]);
  // Manual ordering includes pins temporarily displayed in Needs you.
  const allPins = useMemo(() => pinned.concat(attention.filter(task => task.pinnedAt !== undefined)).sort(compareTasks), [pinned, attention]);
  const visible = matches.slice(0, limit);
  const selected = activeId && !needle && !drawer ? recent.find(task => task.taskId === activeId) : undefined;
  const entries = (tasks: TaskState[]) => tasks.map(task => (
    <NavigationEntry key={task.taskId} current={task.taskId === activeId} className={details.has(task.taskId) ? "min-h-12" : undefined}
      {...sessionDescription(task, repos)} onClick={event => onNavigate(task.taskId, event.detail === 0)}>
      {(!drawer || needsResponse(task)) && <SessionIcon task={task} />}
      <SessionLabel task={task} detail={details.get(task.taskId)} />
      {task.pinnedAt !== undefined && <Pin className="ml-auto size-3.5 text-muted-foreground" aria-hidden="true" />}
    </NavigationEntry>
  ));
  return <>
    {needle ? <NavigationSection title="Results">{entries(visible)}</NavigationSection> : <>
      {attention.length > 0 && <NavigationSection title="Needs you">{entries(attention)}</NavigationSection>}
      <PinnedNavigation tasks={pinned} allPins={allPins} repos={repos} drawer={drawer} details={details} activeId={activeId} onNavigate={onNavigate} />
      {selected && !visible.includes(selected) && <NavigationSection title="Current">{entries([selected])}</NavigationSection>}
      {visible.length > 0 && <NavigationSection title="Recent tasks">{entries(visible)}</NavigationSection>}
    </>}
    {onMore && matches.length > limit && <Button variant="ghost" size="sm" className="mx-3" onClick={onMore}>Show more</Button>}
    {loading && <p role="status" className="p-4 text-sm text-muted-foreground"><Pending>Loading sessions…</Pending></p>}
    {!loading && !(needle ? matches : groups).length && <p role="status" className="px-5 py-2 text-sm text-muted-foreground">
      {needle ? "No matching sessions" : "Your tasks will appear here."}
    </p>}
  </>;
}

export function DrawerSessions(props: Sessions & { onNavigate: (id: string) => void }) {
  return <SessionRows {...props} drawer limit={20} />;
}

export function SessionNavigation({ switching, ...sessions }: Sessions & { switching: ReturnType<typeof useSessionSwitching> }) {
  const [query, setQuery] = useActionState(sessionQueryKey, "");
  const [limit, setLimit] = useActionState("navigation:session-limit", pageSize);
  const list = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const needle = query.trim().toLocaleLowerCase();
  const { activeId, loading } = sessions;
  useListPosition(viewport, loading ? undefined : "sessions:" + needle);
  useLayoutEffect(() => {
    if (!loading && activeId && !needle && !viewport.current?.scrollTop) {
      list.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
    }
  }, [activeId, loading, needle]);

  const changeQuery = (value: string) => {
    setQuery(value);
    setLimit(pageSize);
  };
  return <NavigationList ref={list} className="flex min-h-0 flex-1 flex-col"
    onCancel={() => { changeQuery(""); switching.cancel(); }}>
    <SearchField inputRef={switching.input} label="Search sessions" placeholder="Search active tasks"
      clearLabel="Clear session search" value={query} onChange={changeQuery} compact shortcut className="mx-3 mb-1 shrink-0" />
    {needle && <Button variant="ghost" size="sm" className="mx-3 justify-start rounded-xl text-muted-foreground"
      onClick={() => openAllTasks(true)}><Search data-icon="inline-start" />Search all tasks</Button>}
    <ScrollArea className="flex-1" contentClassName="pb-3" viewportProps={{ ref: viewport }}>
      <SessionRows {...sessions} limit={limit} needle={needle} onNavigate={switching.openSession} onMore={() => setLimit(limit + pageSize)} />
    </ScrollArea>
  </NavigationList>;
}
