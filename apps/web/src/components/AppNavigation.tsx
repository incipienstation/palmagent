import { usePinkyPreference } from "../pinky-preference";
import { TaskTitle } from "./TaskTitle";
import { Pending } from "@/components/ui/spinner";
import { onConversationNotification } from "../conversation-notifications";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { TaskState } from "@palmagent/shared";
import { BarChart3, Check, Clock3, Folder, Gamepad2, ListTodo, PanelLeftClose, Settings, Sparkles, SquarePen, Terminal } from "lucide-react";
import type { ConnState } from "../hooks/useInbox";
import { useStoredPreference } from "../hooks/useStoredPreference";
import { useUpdateState } from "../update-state";
import { desktopQuery, navigate, type Route } from "../router";
import { compareTasks, groupTasks, needsResponse } from "../lib/task-order";
import { DesktopNavigation, NavigationTarget, type Destination } from "./DesktopNavigation";
import { SessionNavigation } from "./SessionNavigation";
import { PinkyThreadList } from "./PinkyRoom";
import { NavigationEntry, NavigationSection } from "./NavigationSection";
import { PinnedNavigation } from "./PinnedNavigation";
import { useRepos } from "../hooks/useRepos";
import { newTaskPath, spaceActivities, spacePath, spaceQualifier } from "../space-context";
import { ScrollArea } from "./ui/scroll-area";
import { Button } from "./ui/button";
import { NavigationDrawer, NavigationDrawerDescription, NavigationDrawerTitle } from "./NavigationDrawer";
import { SettingsPage } from "./SettingsPage";
import { useArcadeMode } from "../ArcadeModeProvider";
import { SurvivorSheet } from "../games/SurvivorSheet";
import { onGameDelivery, warmSurvivor, type GameDelivery } from "../games/play-events";

const sidebarPreference = "pref:desktop-navigation";
function readSidebarPreference(): "open" | "closed" {
  try { return localStorage.getItem(sidebarPreference) === "closed" ? "closed" : "open"; }
  catch { return "open"; }
}

function visibleNavigationTrigger() {
  return [...document.querySelectorAll<HTMLButtonElement>('button[aria-label="Open navigation"]')]
    .find(button => button.getClientRects().length > 0) ?? null;
}

const NavigationContext = createContext<{
  openNavigation: (trigger: HTMLButtonElement) => void;
  openGame?: (trigger: HTMLButtonElement) => void;
  desktop: boolean;
  desktopSidebar: boolean;
} | null>(null);

export const useAppNavigation = () => useContext(NavigationContext);

// Keep navigation outside route views so closing a drawer never loses its
// animation, focus restoration, or the app's single shared inbox stream.
export function AppNavigation({ route, active, tasks, conn, loading, children }: {
  route: Route; active?: TaskState;
  tasks: TaskState[]; conn: ConnState; loading: boolean; children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [desktop, setDesktop] = useState(() => window.matchMedia(desktopQuery).matches);
  const [sidebar, setSidebar] = useStoredPreference(sidebarPreference, readSidebarPreference);
  const desktopSidebar = desktop && sidebar === "open";
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  const collapseButton = useRef<HTMLButtonElement>(null);
  const settingsButton = useRef<HTMLButtonElement>(null);
  const focusNavigation = useRef(false);
  useLayoutEffect(() => {
    const query = window.matchMedia(desktopQuery);
    const change = () => {
      const active = document.activeElement;
      focusNavigation.current = active instanceof HTMLElement && !!active.closest('[data-app-navigation], button[aria-label="Open navigation"]');
      setOpen(false);
      setDesktop(query.matches);
    };
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);
  useLayoutEffect(() => {
    if (!focusNavigation.current) return;
    focusNavigation.current = false;
    const target = desktopSidebar ? collapseButton.current : visibleNavigationTrigger();
    target?.focus({ preventScroll: true });
  }, [desktop, desktopSidebar]);
  const { enabled: arcadeMode } = useArcadeMode();
  const [gameOpen, setGameOpen] = useState(false);
  const [delivery, setDelivery] = useState<GameDelivery>();
  const newGameConversation = useRef(false);
  useEffect(() => {
    if (!arcadeMode) { setGameOpen(false); setDelivery(undefined); return; }
    void warmSurvivor();
    return onGameDelivery(event => {
      if (event.state === "sending") {
        newGameConversation.current = !event.taskId;
        const active = document.activeElement;
        if (active instanceof HTMLElement) { trigger.current = active; active.blur(); }
        setDelivery(event); setGameOpen(true);
      } else setDelivery(current => current?.id === event.id ? event : current);
    });
  }, [arcadeMode]);
  const { repos, loading: loadingSpaces, error: spacesError } = useRepos();
  const [settingsOpen, setSettingsOpen] = useUpdateState("settings:open", false);
  const trigger = useRef<HTMLElement | null>(null);
  const afterClose = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!desktop) return;
    // Resizing can remove the drawer before its closing animation completes.
    const action = afterClose.current;
    afterClose.current = null;
    action?.();
  }, [desktop]);
  const gameTaskId = route.name === "task" ? route.id : delivery?.taskId;
  const automaticGameClose = useRef(false);
  useEffect(() => onConversationNotification(({ taskId, initial }) => {
    if (!gameOpen || taskId !== gameTaskId || (initial && !newGameConversation.current)) return;
    automaticGameClose.current = true;
    setGameOpen(false);
  }), [gameOpen, gameTaskId]);
  const { attention, pinned, recent } = useMemo(() =>
    groupTasks(tasks.filter(task => task.status !== "archived").sort(compareTasks), desktop), [tasks, desktop]);
  const openNavigation = useCallback((element: HTMLButtonElement) => {
    trigger.current = element;
    if (desktop) {
      focusNavigation.current = true;
      setSidebar("open");
    } else setOpen(true);
  }, [desktop, setSidebar]);
  const openGame = useCallback((element: HTMLButtonElement) => {
    trigger.current = element;
    newGameConversation.current = false;
    setDelivery(undefined); setGameOpen(true);
  }, []);
  const context = useMemo(() => ({ openNavigation, desktop, desktopSidebar, openGame: arcadeMode ? openGame : undefined }), [openNavigation, desktop, desktopSidebar, arcadeMode, openGame]);
  const restoreFocus = () => {
    const desktopTarget = trigger.current?.getAttribute("aria-label") === "Settings" ? settingsButton.current : collapseButton.current;
    const target = trigger.current?.getClientRects().length ? trigger.current : desktopSidebar ? desktopTarget : visibleNavigationTrigger();
    target?.focus();
  };
  const go = (path: string) => { setOpen(false); navigate(path); };
  const showAfterClose = (action: () => void) => { afterClose.current = action; setOpen(false); };
  const [pinky] = usePinkyPreference();
  const inPinky = pinky && (route.name === "pinky" || (route.name === "task" && !!route.pinky));
  const inSpaces = route.name === "spaces" || route.name === "space";
  const inTasks = route.name === "inbox" || (desktop && !inPinky && (route.name === "new" || route.name === "task" || route.name === "pinky"));
  const newTask = () => {
    if (route.name === "new") {
      const focus = () => document.getElementById("dispatch-prompt")?.focus({ preventScroll: true });
      if (open) showAfterClose(focus);
      else focus();
      return;
    }
    go(newTaskPath(route.name === "space" ? route.repoId : inPinky || active?.origin === "pinky" ? undefined : active?.repoId));
  };
  const destinations: Destination[] = [
    { label: "Tasks", icon: ListTodo, active: inTasks, onClick: desktop ? newTask : () => go("/tasks"), attention: desktop ? !!attention.length : tasks.some(needsResponse) },
    ...(pinky ? [{ label: "Pinky", icon: Sparkles, active: inPinky, onClick: () => go("/pinky") }] : []),
    { label: "Spaces", icon: Folder, active: route.name === "spaces" || (desktop && inSpaces), onClick: () => go("/spaces") },
    { label: "Routines", icon: Clock3, active: route.name === "routines", onClick: () => go("/routines") },
    { label: "Terminals", icon: Terminal, active: route.name === "terminals", onClick: () => go("/terminals") },
    { label: "Agents", icon: BarChart3, active: route.name === "usage", onClick: () => go("/agents") },
  ];
  const navigationLinks = (
        <nav aria-label="Main navigation" className="shrink-0 flex flex-col gap-1 px-3 pb-4">
          {destinations.map(({ label, icon: Icon, active, onClick, attention: needsAttention }) => <Button key={label}
            variant={active ? "selected" : "ghost"} size="navigation"
            aria-label={label} aria-description={needsAttention ? "Tasks need attention" : undefined} aria-current={active ? "page" : undefined} onClick={onClick}>
            <Icon data-icon="inline-start" /><span className="flex-1 text-left">{label}</span>
            {needsAttention && <span className="size-2 rounded-full bg-amber" aria-label="Tasks need attention" />}
            {active && <Check data-icon="inline-end" />}
          </Button>)}
          {arcadeMode && <Button variant="ghost" size="navigation" onClick={event => {
            if (open) showAfterClose(() => { newGameConversation.current = false; setDelivery(undefined); setGameOpen(true); });
            else openGame(event.currentTarget);
          }}><Gamepad2 data-icon="inline-start" />Arcade</Button>}
        </nav>
  );
  const pinnedNavigation = <PinnedNavigation tasks={pinned} activeId={route.name === "task" ? route.id : undefined}
    onNavigate={id => go(`/task/${encodeURIComponent(id)}`)} />;
  const activities = useMemo(() => spaceActivities(tasks), [tasks]);
  const spaces = useMemo(() => [...repos.values()].sort((a, b) =>
    (activities.get(b.id)?.latest ?? 0) - (activities.get(a.id)?.latest ?? 0) || a.name.localeCompare(b.name)), [repos, activities]);
  const drawerBody = <>
    <ScrollArea className="min-h-0 flex-1" contentClassName="pb-4">
      {navigationLinks}
      <div className="mx-5 border-t border-border" />
      {pinnedNavigation}
      <NavigationSection title="Recent tasks">
        {loading && <span role="status" className="px-3 text-xs text-muted-foreground"><Pending>Loading recent tasks</Pending></span>}
        {!loading && recent.length === 0 && <p className="px-3 py-3 text-sm text-muted-foreground">Your tasks will appear here.</p>}
        {recent.slice(0, 20).map(task => <NavigationEntry key={task.taskId} current={route.name === "task" && route.id === task.taskId}
          onClick={() => go(`/task/${encodeURIComponent(task.taskId)}`)}>
          <span className="truncate"><TaskTitle task={task} /></span>
        </NavigationEntry>)}
      </NavigationSection>
    </ScrollArea>
    <div className="flex shrink-0 items-center gap-3 px-4 pt-3 pb-[calc(16px+var(--safe-bottom))]">
      <Button className="rounded-full px-5" onClick={newTask}><SquarePen />New task</Button>
      <Button variant="ghost" size="icon-lg" className="ml-auto" aria-label="Settings"
        onClick={() => showAfterClose(() => setSettingsOpen(true))}><Settings /></Button>
    </div>
  </>;
  const logo = <span aria-hidden="true" className="size-6 shrink-0 bg-primary" style={{ mask: "url('/logo.svg') center / contain no-repeat" }} />;
  return <NavigationContext.Provider value={context}>
    <div className="flex h-full">
      {desktopSidebar && <DesktopNavigation destinations={destinations} logo={logo} collapseRef={collapseButton} settingsRef={settingsButton}
        onCollapse={() => { focusNavigation.current = true; setSidebar("closed"); }}
        onSettings={element => { trigger.current = element; setSettingsOpen(true); }}
        onNew={inSpaces || inTasks ? newTask : undefined} onArcade={arcadeMode ? event => openGame(event.currentTarget) : undefined}>
        {route.name === "inbox" ? null : route.name === "routines" || route.name === "terminals" || route.name === "usage" ?
          <ScrollArea key={route.name} className="flex-1" contentClassName="p-2 pt-1"><div ref={setTarget} /></ScrollArea>
        : inSpaces ? <ScrollArea key="spaces" className="flex-1" contentClassName="p-2 pt-1">
          {spaces.map(repo => {
            const suffix = spaceQualifier(repo, repos);
            return <NavigationEntry key={repo.id} current={route.name === "space" && route.repoId === repo.id}
              title={repo.path} onClick={() => go(spacePath(repo.id))}>
              <Folder className="text-muted-foreground" /><span className="truncate">{repo.name}{suffix && <span className="text-muted-foreground"> · {suffix}</span>}</span>
              {!!activities.get(repo.id)?.attention && <span className="ml-auto size-2 shrink-0 rounded-full bg-amber" aria-label="Tasks need attention" />}
            </NavigationEntry>;
          })}
          {!spaces.length && <p role="status" className="p-2 text-sm text-muted-foreground">{loadingSpaces ? "Loading Spaces…" : spacesError ? "Couldn’t load Spaces." : "No Spaces yet"}</p>}
        </ScrollArea> : inPinky ? <ScrollArea key="pinky" className="flex-1" contentClassName="p-2 pt-1">
          <PinkyThreadList current={route.name === "task" ? route.id : undefined} onNavigate={go} />
        </ScrollArea> : <SessionNavigation attention={attention} pinned={pinned} recent={recent} repos={repos} loading={loading}
          activeId={route.name === "task" ? route.id : undefined} />}
      </DesktopNavigation>}
      <div className="min-w-0 flex-1"><NavigationTarget.Provider value={target}>{children}</NavigationTarget.Provider></div>
    </div>
    {!desktop && <NavigationDrawer open={open} onOpenChange={next => {
      if (next) trigger.current = visibleNavigationTrigger();
      setOpen(next);
    }} onAfterClose={() => {
        const action = afterClose.current;
        afterClose.current = null;
        if (action) action();
        else restoreFocus();
      }}>
        <div className="flex shrink-0 items-center gap-2 px-4 pt-[calc(12px+var(--safe-top))] pb-4">
          <NavigationDrawerTitle className="flex min-w-0 flex-1 items-center gap-2.5 text-lg font-semibold">{logo}<span>Palmagent</span></NavigationDrawerTitle>
          <Button variant="ghost" size="icon-lg" aria-label="Close navigation" onClick={() => setOpen(false)}><PanelLeftClose /></Button>
        </div>
        <NavigationDrawerDescription className="sr-only">Navigate your tasks, spaces, and settings.</NavigationDrawerDescription>
        {drawerBody}
    </NavigationDrawer>}
    <SettingsPage open={settingsOpen} onOpenChange={setSettingsOpen}
      onCloseAutoFocus={(event) => { event.preventDefault(); restoreFocus(); }} />
    {arcadeMode && <SurvivorSheet open={gameOpen} onOpenChange={setGameOpen}
      tasks={tasks} delivery={delivery} taskId={gameTaskId} conn={conn}
      onReturn={taskId => { setGameOpen(false); if (taskId && (route.name !== "task" || route.id !== taskId)) navigate(`/task/${encodeURIComponent(taskId)}`); }}
      onCloseAutoFocus={event => {
        event.preventDefault();
        if (automaticGameClose.current) {
          automaticGameClose.current = false;
          // A send may have opened the game from the composer. Return focus to
          // a visible control without reopening the mobile keyboard.
          document.querySelector<HTMLButtonElement>('button[aria-label="Open arcade"]')?.focus({ preventScroll: true });
        } else restoreFocus();
      }} />}
  </NavigationContext.Provider>;
}
