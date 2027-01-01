import { registerBackLayer } from "@/navigation";
import { BackLayerRegistration } from "@/shared/ui/interaction/useBackLayer";
import { ToastRegion } from "@/shared/ui/toaster";
import { useTheme } from "@/ThemeProvider";
import { PinkyLanguageProvider } from "@/pinky-language";
import { usePinkyPreference } from "@/pinky-preference";
import { UpdateFeedback } from "@/components/UpdateFeedback";
import { TelemetryDisclosure } from "@/components/TelemetrySettings";
import { NavigationGestureProvider } from "@/shared/ui/interaction/NavigationGestureProvider";
import { TerminalsView } from "@/components/Terminals";
import { AppNavigation } from "@/components/AppNavigation";
import { taskTitle } from "@/lib/task-title";
import { AuthGate } from "@/auth/AuthGate";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { useInbox } from "@/hooks/useInbox";
import { useDesktop } from "@/shared/ui/interaction/useDesktop";
import { useRoute } from "@/router";
import { SpacesView } from "@/components/Spaces";
import { useRepos } from "@/hooks/useRepos";
import { InboxView } from "@/components/Inbox";
import { useState } from "react";
import type { TaskState } from "@palmagent/shared";
import { navigate } from "@/router";
import { RoutinesView } from "@/components/Routines";
import { UsageView } from "@/components/Usage";
import { TaskDetailView, PinkyHome } from "@/pages/conversation";

function AppInner() {
  const requestedRoute = useRoute();
  const [pinkyEnabled] = usePinkyPreference();
  const desktop = useDesktop();
  const destination = (requestedRoute.name === "pinky" || requestedRoute.name === "task" && requestedRoute.pinky) && !pinkyEnabled ? { name: "inbox" as const } : requestedRoute;
  // A list link still opens the mobile inbox on narrow screens. On desktop
  // it reveals the browser beside the same composer used on the landing page.
  const browse = desktop && destination.name === "inbox" ? (destination.sessionSearch ? "search" : "all") : undefined;
  const route = browse ? { name: "new" as const } : destination;
  const [created, setCreated] = useState<TaskState>();
  const routeKey = route.name === "task" ? route.id : route.name;
  const [conversation, setConversation] = useState<{ key: number; route: string; taskId?: string }>({ key: 0, route: routeKey });
  if (conversation.route !== routeKey) setConversation({
    route: routeKey, key: conversation.key + (route.name === "new" || route.name === "pinky" ? 1 : 0),
    taskId: route.name === "new" || route.name === "pinky" ? undefined : conversation.taskId,
  });
  // Keep the new conversation mounted when its server ID arrives. Other task
  // navigation still gets a fresh controller and scroll/draft scope.
  const onCreated = (task: TaskState) => {
    setCreated(task);
    setConversation(current => ({ ...current, taskId: task.taskId }));
    // Resolving a conversation identity must not close its active game or controls.
    navigate(`/${task.origin === "pinky" ? "pinky" : "task"}/${encodeURIComponent(task.taskId)}`, { replace: true, preserveLayers: true });
  };
  // The single inbox stream lives for the whole app session, independent of the
  // current view, so the task list stays live everywhere (and we never open more
  // than one /api/stream). The task detail opens its own scoped stream on top.
  const inbox = useInbox();
  const { tasks } = inbox;
  const { repos } = useRepos();

  // Per-route browser/OS title (page-first + brand suffix). Centralized here so
  // the route → page-name map lives in one place; the task page reuses the same
  // title-or-prompt-first-line heading TaskDetail shows. Must run before any
  // early return (rules of hooks).
  const listed = route.name === "task" ? tasks.find(t => t.taskId === route.id) : undefined;
  const active = route.name === "task" && created?.taskId === route.id && (!listed || created.updatedAt > listed.updatedAt)
    ? created : listed;
  const pageTitle =
    route.name === "pinky" ? "Pinky" : route.name === "terminals" ? "Terminals" : route.name === "new"
      ? "New task"
      : route.name === "routines"
        ? "Routines"
        : route.name === "usage"
          ? "Agents"
          : route.name === "task"
            ? route.pinky ? "Pinky" : active ? taskTitle(active) : "Task"
            : route.name === "spaces" ? "Spaces" : route.name === "space" ? repos.get(route.repoId)?.name ?? "Space" : "Tasks";
  useDocumentTitle(pageTitle);

  const view = route.name === "terminals" ? <TerminalsView key={route.taskId ?? route.repoId ?? "all"} repoId={route.repoId} taskId={route.taskId} />
    : route.name === "routines" ? <RoutinesView />
    : route.name === "usage" ? <UsageView />
    : route.name === "pinky" ? <PinkyHome />
    : route.name === "task" || route.name === "new" ? <TaskDetailView pinkyThread={route.name === "task" && route.pinky} projects={tasks} key={route.name !== "task" || route.id === conversation.taskId ? `new-${conversation.key}` : route.id} taskId={route.name === "task" ? route.id : undefined} initialRepoId={route.name === "new" ? route.repoId : undefined} task={active} onCreated={onCreated} />
    : route.name === "spaces" || route.name === "space" ? <SpacesView repoId={route.name === "space" ? route.repoId : undefined}
        all={route.name === "spaces" && route.all} inbox={inbox} />
    : <InboxView sessionSearch={route.name === "inbox" && route.sessionSearch} inbox={inbox} />;
  const inPinky = route.name === "pinky" || (route.name === "task" && (route.pinky || active?.origin === "pinky"));
  return <PinkyLanguageProvider active={!!inPinky}>
    <AppNavigation route={route} browse={browse} active={active} inbox={inbox}>{view}<TelemetryDisclosure /></AppNavigation>
  </PinkyLanguageProvider>;
}

export function App() {
  // AuthGate decides login vs app vs enrollment; AppInner (and its live SSE
  // stream) only mounts once authenticated.
  const { resolved } = useTheme();
  return <NavigationGestureProvider>
    <BackLayerRegistration value={registerBackLayer}>
      <UpdateFeedback><AuthGate><AppInner /></AuthGate></UpdateFeedback>
      <ToastRegion theme={resolved} />
    </BackLayerRegistration>
  </NavigationGestureProvider>;
}
