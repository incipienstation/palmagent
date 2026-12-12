import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { type Repo, type TaskState } from "@palmagent/shared";
import { Pin, Search, X } from "lucide-react";
import { compareTasks, matchesTask } from "../lib/task-order";
import { sessionDescription, SessionIcon } from "./SessionIcon";
import { navigate } from "../router";
import { NavigationEntry, NavigationSection } from "./NavigationSection";
import { PinnedNavigation } from "./PinnedNavigation";
import { TaskTitle } from "./TaskTitle";
import { Button } from "./ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "./ui/input-group";
import { ScrollArea } from "./ui/scroll-area";
import { Pending } from "./ui/spinner";

const pageSize = 40;
const openSession = (id: string) => navigate("/task/" + encodeURIComponent(id));

export function SessionNavigation({ attention, pinned, recent, activeId, repos, loading }: {
  attention: TaskState[]; pinned: TaskState[]; recent: TaskState[]; activeId?: string; repos: Map<string, Repo>; loading: boolean;
}) {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const needle = query.trim().toLocaleLowerCase();
  const matches = useMemo(() => needle
    ? [...attention, ...pinned, ...recent].filter(task => matchesTask(task, repos, needle))
    : recent, [attention, pinned, recent, needle, repos]);
  // Reordering still uses the full manual order, including pins temporarily in Needs you.
  const allPins = useMemo(() => pinned.concat(attention.filter(task => task.pinnedAt !== undefined)).sort(compareTasks), [pinned, attention]);
  const visible = matches.slice(0, limit);
  const selected = activeId && !needle ? recent.find(task => task.taskId === activeId) : undefined;

  useLayoutEffect(() => {
    if (!loading && activeId && !needle) {
      list.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
    }
  }, [activeId, loading, needle]);

  useEffect(() => {
    const shortcut = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.altKey || event.shiftKey
        || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
      const input = search.current;
      if (!input || input.closest('[aria-hidden="true"],[inert]') || document.querySelector('[aria-modal="true"],[role="menu"]')) return;
      event.preventDefault();
      if (document.activeElement instanceof HTMLElement && !list.current?.contains(document.activeElement)) {
        returnFocus.current = document.activeElement;
      }
      input.select();
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

  const changeQuery = (value: string) => {
    setQuery(value);
    setLimit(pageSize);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229
      || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const input = search.current;
    const target = event.target;
    if (!(target instanceof HTMLElement) || !event.currentTarget.contains(target)) return;
    if (event.key === "Escape") {
      event.preventDefault();
      changeQuery("");
      if (returnFocus.current?.isConnected) returnFocus.current.focus({ preventScroll: true });
      else input?.focus();
      returnFocus.current = null;
      return;
    }
    if (target !== input && !target.matches("[data-navigation-entry]")) return;
    const enter = event.key === "Enter" && target === input;
    if (!enter && event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const rows = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("[data-navigation-entry]"));
    const index = rows.findIndex(row => row === target);
    const next = event.key === "ArrowUp" ? (index < 0 ? rows.length - 1 : index - 1) : index + 1;
    const row = rows[next];
    if (next === -1) input?.focus();
    row?.focus();
    if (enter) row?.click();
  };

  const entries = (tasks: TaskState[]) => tasks.map(task => {
    const isPinned = task.pinnedAt !== undefined;
    return <NavigationEntry key={task.taskId} current={task.taskId === activeId}
      {...sessionDescription(task, repos)} onClick={() => openSession(task.taskId)}>
      <SessionIcon task={task} /><span className="truncate"><TaskTitle task={task} /></span>
      {isPinned && <Pin className="ml-auto size-3.5 text-muted-foreground" aria-hidden="true" />}
    </NavigationEntry>;
  });

  return <div ref={list} className="flex min-h-0 flex-1 flex-col" onKeyDown={onKeyDown}>
    <InputGroup className="mx-3 mb-1 shrink-0 flex-nowrap gap-2 rounded-xl pr-2 pl-2.5">
      <InputGroupInput ref={search} type="search" aria-label="Search sessions" placeholder="Search active tasks"
        value={query} onChange={event => changeQuery(event.target.value)} className="h-9 text-sm" spellCheck={false}
        aria-keyshortcuts="Control+k Meta+k" />
      <InputGroupAddon className="text-muted-foreground"><Search className="size-4" /></InputGroupAddon>
      <InputGroupAddon align="inline-end">
        {query ? <Button variant="ghost" size="icon-sm" aria-label="Clear session search"
          onClick={() => { changeQuery(""); search.current?.focus(); }}><X /></Button>
          : <kbd className="hidden text-xs text-muted-foreground lg:block">{/Mac/.test(navigator.platform) ? "⌘K" : "Ctrl K"}</kbd>}
      </InputGroupAddon>
    </InputGroup>
    <ScrollArea className="flex-1" contentClassName="pb-3" key={needle ? "search" : "sessions"}>
      {needle ? <NavigationSection title="Results">{entries(visible)}</NavigationSection> : <>
        {attention.length > 0 && <NavigationSection title="Needs you">{entries(attention)}</NavigationSection>}
        <PinnedNavigation tasks={pinned} allPins={allPins} repos={repos} activeId={activeId} onNavigate={openSession} />
        {selected && !visible.includes(selected) && <NavigationSection title="Current">{entries([selected])}</NavigationSection>}
        {visible.length > 0 && <NavigationSection title="Recent tasks">{entries(visible)}</NavigationSection>}
      </>}
      {matches.length > limit && <Button variant="ghost" size="sm" className="mx-3" onClick={() => setLimit(limit + pageSize)}>Show more</Button>}
      {loading && <p role="status" className="p-4 text-sm text-muted-foreground"><Pending>Loading sessions…</Pending></p>}
      {!loading && !matches.length && (needle || !pinned.length && !attention.length) && <p role="status" className="px-5 py-2 text-sm text-muted-foreground">
        {needle ? "No matching sessions" : "Your tasks will appear here."}
      </p>}
    </ScrollArea>
  </div>;
}
