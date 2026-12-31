import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { navigationEntries } from "@/design-system/patterns/Navigation";
import { SessionList, type Sessions, type PinnedGroupProps } from "@/design-system/product/SessionList";
import { useActionState } from "../action-state";
import { openSessionSearch, sessionQueryKey } from "../session-search";
import { navigate } from "../router";
import { PinnedNavigation } from "./PinnedNavigation";
import { moveTaskPin, useTaskMutations } from "../task-mutations";

function PinnedSessions(props: PinnedGroupProps) {
  const mutations = useTaskMutations();
  const busy = props.allPins.some(task => mutations.get(task.taskId)?.pending);
  return <PinnedNavigation {...props} busy={busy} movePin={moveTaskPin} />;
}

const pageSize = 40;
type SwitchTarget = "search" | "row";

// A shortcut can reveal a closed sidebar for one selection without writing the preference.
export function useSessionSwitching(enabled: boolean, docked: boolean, activeId?: string) {
  const [temporary, setTemporary] = useState<SwitchTarget | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const focusTask = useRef<string | null>(null);

  const focusTarget = useCallback((target: SwitchTarget) => {
    if (target === "row" && list.current) {
      const rows = navigationEntries(list.current);
      const row = rows.find(entry => entry.getAttribute("aria-current") === "page") ?? rows[0];
      if (row) return row.focus();
    }
    input.current?.select();
  }, []);

  const beginSwitch = useCallback((target: SwitchTarget) => {
    if (document.querySelector('[aria-modal="true"],[role="dialog"][data-state="open"],[role="menu"],[role="listbox"]')
      || input.current?.closest('[aria-hidden="true"],[inert]')) return false;
    const active = document.activeElement;
    if (active instanceof HTMLElement && !active.closest("[data-app-navigation]")) returnFocus.current = active;
    if (input.current) focusTarget(target);
    else setTemporary(target);
    return true;
  }, [focusTarget]);
  const focusSessions = useCallback(() => beginSwitch("row"), [beginSwitch]);

  useEffect(() => {
    if (!enabled) {
      setTemporary(null);
      returnFocus.current = null;
      return;
    }
    const shortcut = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.altKey || event.shiftKey
        || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
      if (beginSwitch("search")) event.preventDefault();
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [enabled, beginSwitch]);
  useLayoutEffect(() => {
    if (temporary) focusTarget(temporary);
  }, [temporary, focusTarget]);
  useLayoutEffect(() => {
    if (enabled && activeId && focusTask.current === activeId) {
      document.getElementById("task-compose-" + activeId)?.focus({ preventScroll: true });
    }
    focusTask.current = null;
  }, [enabled, activeId]);

  const cancel = () => {
    setTemporary(null);
    if (returnFocus.current?.isConnected) returnFocus.current.focus({ preventScroll: true });
    else if (docked) input.current?.focus();
    returnFocus.current = null;
  };
  const openSession = (id: string, keyboard: boolean) => {
    setTemporary(null);
    returnFocus.current = null;
    if (keyboard && activeId === id) document.getElementById("task-compose-" + id)?.focus({ preventScroll: true });
    else if (keyboard) focusTask.current = id;
    navigate("/task/" + encodeURIComponent(id), { resumeReading: true });
  };
  return { input, list, focusSessions: enabled ? focusSessions : undefined, temporary: enabled && !!temporary, cancel, openSession };
}

export function DrawerSessions(props: Sessions & { destinations: ReactNode; onNavigate(id: string): void; onSearchAll(query: string): void }) {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(20);
  const input = useRef<HTMLInputElement>(null);
  return <SessionList {...props} drawer input={input} query={query} PinnedGroup={PinnedSessions}
    onChange={value => { setQuery(value); setLimit(20); }}
    limit={limit} onMore={() => setLimit(limit + pageSize)} />;
}

export function SessionNavigation({ switching, ...sessions }: Sessions & { switching: ReturnType<typeof useSessionSwitching> }) {
  const [query, setQuery] = useActionState(sessionQueryKey, "");
  const [limit, setLimit] = useActionState("navigation:session-limit", pageSize);
  return <SessionList {...sessions} PinnedGroup={PinnedSessions} listRef={switching.list} input={switching.input} onNavigate={switching.openSession} onCancel={switching.cancel}
    query={query} onChange={value => { setQuery(value); setLimit(pageSize); }}
    limit={limit} onMore={() => setLimit(limit + pageSize)} onSearchAll={openSessionSearch} shortcut />;
}
