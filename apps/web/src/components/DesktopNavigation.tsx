import { createContext, useContext, useState, type MouseEventHandler, type ReactNode, type Ref } from "react";
import { createPortal } from "react-dom";
import { Gamepad2, PanelLeftClose, Settings, SquarePen, type LucideIcon } from "lucide-react";
import { Button } from "./ui/button";
import { ScrollArea } from "./ui/scroll-area";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

export type Destination = {
  label: string; icon: LucideIcon; active: boolean; attention?: boolean; onClick: MouseEventHandler<HTMLButtonElement>;
};

// Let a view put its existing selection controls in the dock without a second data owner.
export const NavigationTarget = createContext<HTMLDivElement | null>(null);

export function useNavigationSelection<T extends string>() {
  const docked = useContext(NavigationTarget);
  const [selected, select] = useState<T>();
  return [docked ? selected : undefined, select] as const;
}

export function NavigationPanel({ children }: { children: ReactNode }) {
  const target = useContext(NavigationTarget);
  return target && createPortal(children, target);
}

function RailButton({ label, icon: Icon, active, attention, onClick }: Destination) {
  return <Tooltip>
    <TooltipTrigger asChild>
      <Button variant={active ? "selected" : "ghost"} size="icon-lg" className="relative rounded-xl" onClick={onClick}
        aria-label={label} aria-current={active ? "page" : undefined} aria-description={attention ? "Tasks need attention" : undefined}>
        <Icon />
        {attention && <span className="absolute top-1 right-1 size-2 rounded-full bg-amber" />}
      </Button>
    </TooltipTrigger>
    <TooltipContent side="right">{label}</TooltipContent>
  </Tooltip>;
}

export function DesktopNavigation({ destinations, logo, collapseRef, settingsRef, onCollapse, onSettings, onNew, onArcade, children }: {
  destinations: Destination[]; logo: ReactNode; collapseRef: Ref<HTMLButtonElement>; settingsRef: Ref<HTMLButtonElement>;
  onCollapse(): void; onSettings(trigger: HTMLButtonElement): void; onNew?: () => void; onArcade?: MouseEventHandler<HTMLButtonElement>; children: ReactNode;
}) {
  const title = destinations.find(item => item.active)?.label ?? "Tasks";
  return <aside data-app-navigation aria-label="Space navigation"
    className="group/dock flex h-full w-66 shrink-0 border-r bg-card/45 pt-[var(--safe-top)] pb-[var(--safe-bottom)] lg:w-80">
    <div className="flex w-14 shrink-0 flex-col items-center border-r">
      <div className="flex h-14 shrink-0 items-center" title="Palmagent">{logo}</div>
      <ScrollArea className="w-full flex-1">
        <nav aria-label="Main navigation" className="flex flex-col items-center gap-1 py-1">
          {destinations.map(item => <RailButton key={item.label} {...item} />)}
          {onArcade && <RailButton label="Arcade" icon={Gamepad2} active={false} onClick={onArcade} />}
        </nav>
      </ScrollArea>
      <Button ref={settingsRef} variant="ghost" size="icon-lg" className="my-2 rounded-xl" title="Settings" aria-label="Settings"
        onClick={event => onSettings(event.currentTarget)}><Settings /></Button>
    </div>
    <div className="flex min-w-0 flex-1 flex-col">
      <div className="flex h-14 shrink-0 items-center gap-1 pr-2 pl-4">
        <span className="min-w-0 flex-1 truncate text-base font-semibold">{title}</span>
        {onNew && <Button variant="ghost" size="icon" className="rounded-xl"
          aria-label="New task" title="New task"
          onClick={onNew}><SquarePen className="size-4.5" /></Button>}
        <Button ref={collapseRef} variant="ghost" size="icon" className="rounded-xl" aria-label="Collapse navigation"
          title="Collapse navigation" onClick={onCollapse}><PanelLeftClose className="size-4.5" /></Button>
      </div>
      {children}
    </div>
  </aside>;
}
