import { Workspace } from "@/design-system/screens/Workspace";
import { useDesktop } from "@/shared/ui/interaction/useDesktop";
import { MobileNavigation } from "./MobileNavigation";
import { usePinkyPreference } from "../pinky-preference";
import { onConversationNotification } from "../conversation-notifications";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { TaskState } from "@palmagent/shared";
import { BarChart3, Check, Clock3, Folder, Gamepad2, ListTodo, PanelLeftClose, Settings, Sparkles, SquarePen, Terminal } from "lucide-react";
import type { Inbox } from "../hooks/useInbox";
import { useStoredPreference } from "../hooks/useStoredPreference";
import { useActionState } from "../action-state";
import { useUpdateState } from "../update-state";
import { navigate, type Route } from "../router";
import { compareTasks, groupTasks } from "../lib/task-order";
import { NavigationTarget } from "@/shared/ui/patterns/NavigationPanel";
import { DesktopNavigation, type Destination } from "./DesktopNavigation";
import { NavigationActions } from "./SessionActionsMenu";
import { openSessionSearch } from "../session-search";
import { TaskBrowser } from "./TaskBrowser";
import { DrawerSessions, useSessionSwitching } from "./SessionNavigation";
import { useRepos } from "../hooks/useRepos";
import { newTaskPath, selectedSpaceKey, spacePath } from "../space-context";
import { ScrollArea } from "@/shared/ui/scroll-area";
import { Button, IconButton } from "@/shared/ui/button";
import { HeaderActions } from "@/shared/ui/navigation-header";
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
  openGame?: (trigger: HTMLButtonElement) => void;
  desktop: boolean;
  desktopSidebar: boolean;
  focusSessions?: () => boolean;
  spacesPath: string;
} | null>(null);

export const useAppNavigation = () => useContext(NavigationContext);

// Keep navigation outside route views so closing a drawer never loses its
// animation, focus restoration, or the app's single shared inbox stream.
export function AppNavigation({ route, browse, active, inbox, children }: {
  route: Route; browse?: "all" | "search"; active?: TaskState;
  inbox: Inbox; children: ReactNode;
}) {
  const { tasks, conn, loading } = inbox;
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  const focusNavigation = useRef<"toggle" | "detail" | null>(null);
  const desktop = useDesktop(() => {
    const active = document.activeElement;
    focusNavigation.current = target?.contains(active) ? "detail"
      : active?.closest('[data-app-navigation], button[aria-label="Open navigation"]') ? "toggle" : null;
    setOpen(false);
  });
  const [sidebar, setSidebar] = useStoredPreference(sidebarPreference, readSidebarPreference);
  useLayoutEffect(() => {
    if (browse) setSidebar("open");
  }, [browse, setSidebar]);
  const [pinky] = usePinkyPreference();
  const inPinky = pinky && (route.name === "pinky" || (route.name === "task" && !!route.pinky));
  const activeId = route.name === "task" ? route.id : undefined;
  const switching = useSessionSwitching(desktop && !inPinky && (route.name === "new" || route.name === "task"), sidebar === "open", activeId);
  const desktopSidebar = desktop && (sidebar === "open" || switching.temporary);
  const toggleButton = useRef<HTMLButtonElement>(null);
  const settingsButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!focusNavigation.current) return;
    const back = focusNavigation.current === "detail" && !desktop
      ? document.querySelector<HTMLButtonElement>(".app-view [data-pds-back]") : null;
    focusNavigation.current = null;
    const trigger = desktop ? toggleButton.current ?? settingsButton.current : back ?? visibleNavigationTrigger();
    trigger?.focus({ preventScroll: true });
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
  const { repos } = useRepos();
  const [selectedSpace] = useActionState(selectedSpaceKey, "");
  const lastSpace = desktop && repos.has(selectedSpace) ? selectedSpace : undefined;
  const spacesPath = desktop && !desktopSidebar ? "/all-spaces" : lastSpace ? spacePath(lastSpace) : "/spaces";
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
  const groups = useMemo(() =>
    groupTasks(tasks.filter(task => task.status !== "archived").sort(compareTasks), true), [tasks]);
  const sessions = { ...groups, activeId, repos, loading, error: inbox.error,
    actions: (task: TaskState, subject: string, ordering?: ReactNode) => <NavigationActions showPullRequests={desktop} task={task} subject={subject}
      onArchiveCurrent={task.taskId === activeId ? () => go("/") : undefined}>{ordering}</NavigationActions>,
    retry: { busy: inbox.refreshing, onRetry: () => void inbox.refresh() } };
  const openNavigation = useCallback((element: HTMLButtonElement) => {
    trigger.current = element;
    setOpen(true);
  }, []);
  const openGame = useCallback((element: HTMLButtonElement) => {
    trigger.current = element;
    newGameConversation.current = false;
    setDelivery(undefined); setGameOpen(true);
  }, []);
  const context = useMemo(() => ({
    desktop, desktopSidebar, spacesPath, focusSessions: switching.focusSessions, openGame: arcadeMode ? openGame : undefined,
  }), [desktop, desktopSidebar, spacesPath, switching.focusSessions, arcadeMode, openGame]);
  const restoreFocus = () => {
    const desktopTarget = trigger.current?.getAttribute("aria-label") === "Settings" ? settingsButton.current : toggleButton.current ?? settingsButton.current;
    const target = trigger.current?.getClientRects().length ? trigger.current : desktop ? desktopTarget : visibleNavigationTrigger();
    target?.focus();
  };
  const go = (path: string) => { setOpen(false); navigate(path, { resumeReading: path.startsWith("/task/") }); };
  const showAfterClose = (action: () => void) => { afterClose.current = action; setOpen(false); };
  const inSpaces = route.name === "spaces" || route.name === "space";
  const inTasks = route.name === "inbox" || (desktop && !inPinky && (route.name === "new" || route.name === "task" || route.name === "pinky"));
  const focusPrompt = () => document.getElementById("dispatch-prompt")?.focus({ preventScroll: true });
  const newTask = () => {
    if (route.name === "new") {
      if (open) showAfterClose(focusPrompt);
      else focusPrompt();
      return;
    }
    const space = route.name === "space" ? route.repoId
      : route.name === "spaces" && !route.all && !loading ? lastSpace
      : inPinky || active?.origin === "pinky" ? undefined : active?.repoId;
    go(newTaskPath(space));
  };
  const lastConversation = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    if (!desktop || inPinky) return;
    if (route.name === "task") lastConversation.current = route.id;
    if (route.name === "new") lastConversation.current = undefined;
  }, [desktop, route, inPinky]);
  const openTasks = () => {
    setSidebar("open");
    if (inTasks) return;
    const id = lastConversation.current;
    if (id && tasks.some(task => task.taskId === id && task.status !== "archived")) go("/task/" + encodeURIComponent(id));
    else newTask();
  };
  const newAction = inTasks ? { label: "New task", onClick: newTask } : undefined;
  const destinations: Destination[] = [
    { label: "Tasks", icon: ListTodo, active: inTasks, onClick: desktop ? openTasks : () => go("/tasks"), attention: !!groups.attention.length },
    ...(pinky ? [{ label: "Pinky", icon: Sparkles, active: inPinky, onClick: () => go("/pinky") }] : []),
    { label: "Spaces", icon: Folder, active: route.name === "spaces" || (desktop && inSpaces), onClick: () => go(spacesPath) },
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
            {needsAttention && <span className="size-2 rounded-full bg-warning" aria-label="Tasks need attention" />}
            {active && <Check data-icon="inline-end" />}
          </Button>)}
          {arcadeMode && <Button variant="ghost" size="navigation" onClick={event => {
            if (open) showAfterClose(() => { newGameConversation.current = false; setDelivery(undefined); setGameOpen(true); });
            else openGame(event.currentTarget);
          }}><Gamepad2 data-icon="inline-start" />Arcade</Button>}
        </nav>
  );
  const listOnly = route.name === "spaces" && (route.all || loading || !repos.size);
  const portal = inSpaces || route.name === "routines" || route.name === "terminals" || route.name === "usage";
  const drawerBody = <>
    <ScrollArea className="min-h-0 flex-1" contentClassName="pb-4">
      <DrawerSessions {...sessions} destinations={navigationLinks} onNavigate={id => go("/task/" + encodeURIComponent(id))}
        onSearchAll={query => { setOpen(false); openSessionSearch(query); }} />
    </ScrollArea>
    <div className="flex shrink-0 items-center gap-3 px-4 pt-3 pb-[calc(16px+var(--safe-bottom))]">
      <Button shape="pill" size="lg" onClick={newTask}><SquarePen data-icon="inline-start" />New task</Button>
      <IconButton className="ml-auto" aria-label="Settings"
        onClick={() => showAfterClose(() => setSettingsOpen(true))}><Settings /></IconButton>
    </div>
  </>;
  const logo = <span aria-hidden="true" className="size-6 shrink-0 bg-primary" style={{ mask: "url('/logo.svg') center / contain no-repeat" }} />;
  return <NavigationContext.Provider value={context}>
    <Workspace desktop={desktop} navigation={desktop ?
      <DesktopNavigation destinations={destinations} logo={logo} expanded={desktopSidebar} toggleRef={toggleButton} settingsRef={settingsButton}
        onToggle={() => {
          if (desktopSidebar) switching.cancel();
          focusNavigation.current = "toggle";
          setSidebar(desktopSidebar ? "closed" : "open");
        }}
        onSettings={element => { trigger.current = element; setSettingsOpen(true); }}
        newAction={newAction} onArcade={arcadeMode ? event => openGame(event.currentTarget) : undefined}>
        {listOnly || inPinky ? null : portal ?
          <div key={inSpaces ? "spaces" : route.name} className="flex min-h-0 flex-1 flex-col" ref={setTarget} />
        : <TaskBrowser {...sessions} tasks={tasks} switching={switching} sessionSearch={browse === "search"} />}
      </DesktopNavigation> :
      <MobileNavigation route={route} pinky={pinky} attention={!!groups.attention.length} open={open} onOpen={openNavigation} />}>
      <NavigationTarget.Provider value={desktopSidebar ? target : null}>{children}</NavigationTarget.Provider>
    </Workspace>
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
          <HeaderActions>
            <IconButton aria-label="Close navigation" onClick={() => setOpen(false)}><PanelLeftClose /></IconButton>
          </HeaderActions>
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
