import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { SessionList, SessionRows, type Sessions, type PinnedGroupProps } from "@/design-system/product/SessionList";
import { useActionState } from "../action-state";
import { openAllTasks, sessionQueryKey } from "../session-search";
import { navigate } from "../router";
import { NavigationList } from "./NavigationSection";
import { SearchField } from "./SearchField";
import { PinnedNavigation } from "./PinnedNavigation";
import { moveTaskPin, useTaskMutations } from "../task-mutations";

function PinnedSessions(props: PinnedGroupProps) {
  const mutations = useTaskMutations();
  const busy = props.allPins.some(task => mutations.get(task.taskId)?.pending);
  return <PinnedNavigation {...props} busy={busy} movePin={moveTaskPin} />;
}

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
    navigate("/task/" + encodeURIComponent(id), { resumeReading: true });
  };
  return { input, temporary: enabled && temporary, cancel, openSession };
}

export function DrawerSessions({ destinations, ...props }: Sessions & { destinations: ReactNode; onNavigate: (id: string) => void }) {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(20);
  const input = useRef<HTMLInputElement>(null);
  const needle = query.trim().toLocaleLowerCase();
  return <NavigationList>
    <SearchField compact inputRef={input} label="Search sessions" placeholder="Search sessions" clearLabel="Clear session search"
      className="mx-3 mb-2" value={query} onChange={value => { setQuery(value); setLimit(20); }} />
    {!needle && <>{destinations}<div className="mx-5 border-t border-border" /></>}
    <SessionRows {...props} PinnedGroup={PinnedSessions} drawer needle={needle} limit={limit} onMore={() => setLimit(limit + pageSize)} />
  </NavigationList>;
}

export function SessionNavigation({ switching, ...sessions }: Sessions & { switching: ReturnType<typeof useSessionSwitching> }) {
  const [query, setQuery] = useActionState(sessionQueryKey, "");
  const [limit, setLimit] = useActionState("navigation:session-limit", pageSize);
  return <SessionList {...sessions} PinnedGroup={PinnedSessions} input={switching.input} onNavigate={switching.openSession} onCancel={switching.cancel}
    query={query} onChange={value => { setQuery(value); setLimit(pageSize); }}
    limit={limit} onMore={() => setLimit(limit + pageSize)} onSearchAll={() => openAllTasks(true)} shortcut />;
}
