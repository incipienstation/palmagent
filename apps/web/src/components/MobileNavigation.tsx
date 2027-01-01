import { useLayoutEffect, useRef } from "react";
import { Folder, LayoutGrid, ListTodo, Sparkles, type LucideIcon } from "lucide-react";
import { navigate, type Route } from "../router";
import { useToastObstacle } from "@/shared/ui/interaction/useToastObstacle";
import { IconButton } from "@/shared/ui/button";

function Destination({ label, icon: Icon, active, attention, expanded, onClick, title = label }: {
  label: string; icon: LucideIcon; active: boolean; attention?: boolean; title?: string; expanded?: boolean;
  onClick: (element: HTMLButtonElement) => void;
}) {
  return <IconButton variant={active ? "selected" : "ghost"}
    className="relative w-16 min-w-0 shrink" title={title} aria-label={label}
    aria-expanded={expanded} aria-haspopup={expanded === undefined ? undefined : "dialog"} aria-current={active ? "page" : undefined} aria-description={attention ? "Tasks need attention" : undefined}
    onClick={event => onClick(event.currentTarget)}>
    <Icon />
    {attention && <span className="absolute top-1.5 left-[calc(50%+9px)] size-2 rounded-full bg-warning" />}
  </IconButton>;
}

export function MobileNavigation({ route, pinky, attention, open, onOpen }: {
  route: Route; pinky: boolean; attention: boolean; open: boolean; onOpen: (element: HTMLButtonElement) => void;
}) {
  const current = route.name === "pinky" || (route.name === "task" && route.pinky) ? "pinky"
    : route.name === "space" || route.name === "spaces" ? "spaces"
    : route.name === "inbox" || route.name === "new" || route.name === "task" ? "tasks" : "more";
  // Resume a tab's last page. A second tap takes the reader back to its root.
  const paths = useRef({ tasks: "/tasks", spaces: "/spaces", pinky: "/pinky" });
  useLayoutEffect(() => {
    if (current !== "more") paths.current[current] = route.name === "inbox" && !route.sessionSearch ? "/tasks" : location.hash.slice(1);
    if (!pinky) paths.current.pinky = "/pinky";
  }, [current, route, pinky]);
  const select = (tab: keyof typeof paths.current) => {
    if (tab !== current) navigate(paths.current[tab], { resumeReading: true });
    else if ((tab === "tasks" && (route.name !== "inbox" || route.sessionSearch)) || (tab === "spaces" && route.name === "space")) navigate("/" + tab);
  };
  return <QuickNavigation current={current} pinky={pinky} attention={attention} open={open} onOpen={onOpen} select={select} />;
}

type Tab = "tasks" | "pinky" | "spaces";

export function QuickNavigation({ current, pinky, attention, open, onOpen, select }: {
  current: Tab | "more"; pinky: boolean; attention: boolean; open: boolean;
  onOpen(element: HTMLButtonElement): void; select(tab: Tab): void;
}) {
  const obstacle = useToastObstacle();
  return <nav data-app-navigation ref={obstacle} aria-label="Quick navigation"
    className="mobile-navigation mx-auto flex w-full max-w-lg shrink-0 items-center justify-around bg-background px-3 pt-1 pb-[calc(4px+var(--safe-bottom))]">
    <Destination label="Tasks" icon={ListTodo} active={current === "tasks"} attention={attention} onClick={() => select("tasks")} />
    {pinky && <Destination label="Pinky" icon={Sparkles} active={current === "pinky"} onClick={() => select("pinky")} />}
    <Destination label="Open Spaces" title="Spaces" icon={Folder} active={current === "spaces"} onClick={() => select("spaces")} />
    <Destination label="Open navigation" title="More" icon={LayoutGrid} active={current === "more"} expanded={open} onClick={onOpen} />
  </nav>;
}
