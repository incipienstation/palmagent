import { Inline, Stack, Text } from "@/design-system/primitives/layout";
import { createContext, useContext, type MouseEventHandler, type ReactNode, type Ref } from "react";
import { createPortal } from "react-dom";
import { Gamepad2, PanelLeftClose, PanelLeftOpen, Settings, SquarePen, type LucideIcon } from "lucide-react";
import { NavigationList } from "./NavigationSection";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";
import { ScrollArea } from "./ui/scroll-area";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

export type Destination = {
  label: string; icon: LucideIcon; active: boolean; attention?: boolean; onClick: MouseEventHandler<HTMLButtonElement>;
};

// Let a view put its existing selection controls in the dock without a second data owner.
export const NavigationTarget = createContext<HTMLDivElement | null>(null);

export function NavigationPanel({ children, onCancel }: { children: ReactNode; onCancel?: () => void }) {
  const target = useContext(NavigationTarget);
  return target && createPortal(<NavigationList className="flex min-h-0 flex-1 flex-col" onCancel={onCancel}>{children}</NavigationList>, target);
}

function RailButton({ label, icon: Icon, active, attention, onClick }: Destination) {
  return <Tooltip>
    <TooltipTrigger asChild>
      <Button variant={active ? "selected" : "ghost"} size="icon-lg" className="relative rounded-xl" onClick={onClick}
        aria-label={label} aria-current={active ? "page" : undefined} aria-description={attention ? "Tasks need attention" : undefined}>
        <Icon />
        {attention && <span className="absolute top-1 right-1 size-2 rounded-full bg-warning" />}
      </Button>
    </TooltipTrigger>
    <TooltipContent side="right">{label}</TooltipContent>
  </Tooltip>;
}

export function DesktopNavigation({ destinations, logo, expanded, toggleRef, settingsRef, onToggle, onSettings, newAction, onArcade, children }: {
  destinations: Destination[]; logo: ReactNode; expanded: boolean; toggleRef: Ref<HTMLButtonElement>; settingsRef: Ref<HTMLButtonElement>;
  onToggle(): void; onSettings(trigger: HTMLButtonElement): void;
  newAction?: { label: string; onClick(): void }; onArcade?: MouseEventHandler<HTMLButtonElement>; children: ReactNode;
}) {
  const title = destinations.find(item => item.active)?.label ?? "Tasks";
  const panel = expanded && children;
  const collapsed = children && !expanded;
  const label = expanded ? "Collapse navigation" : "Open navigation";
  const ToggleIcon = expanded ? PanelLeftClose : PanelLeftOpen;
  const toggle = <Button ref={toggleRef} variant="ghost" size="icon" className="rounded-xl" aria-label={label}
    title={label} aria-expanded={expanded} onClick={onToggle}><ToggleIcon className="size-4.5" /></Button>;
  return <aside data-pds-density="compact" data-app-navigation aria-label="Space navigation"
    className={cn("group/dock flex h-full shrink-0 bg-card/60 pt-[var(--safe-top)] pb-[var(--safe-bottom)]", panel && "w-72 border-r lg:w-84")}>
    <div className="flex w-14 shrink-0 flex-col items-center border-r">
      <div className="flex h-14 shrink-0 items-center" title={collapsed ? undefined : "Palmagent"}>{collapsed ? toggle : logo}</div>
      <ScrollArea className="w-full flex-1">
        <Stack asChild align="center" gap="related" className="py-1"><nav aria-label="Main navigation">
          {destinations.map(item => <RailButton key={item.label} {...item} />)}
          {onArcade && <RailButton label="Arcade" icon={Gamepad2} active={false} onClick={onArcade} />}
        </nav></Stack>
      </ScrollArea>
      <Button ref={settingsRef} variant="ghost" size="icon-lg" className="my-2 rounded-xl" title="Settings" aria-label="Settings"
        onClick={event => onSettings(event.currentTarget)}><Settings /></Button>
    </div>
    {panel && <div className="flex min-w-0 flex-1 flex-col">
      <Inline gap="related" className="h-14 shrink-0 pr-2 pl-4">
        <Text variant="reading" weight="semibold" lines={1} className="flex-1">{title}</Text>
        {newAction && <Button variant="ghost" size="icon" className="rounded-xl"
          aria-label={newAction.label} title={newAction.label}
          onClick={newAction.onClick}><SquarePen className="size-4.5" /></Button>}
        {toggle}
      </Inline>
      {panel}
    </div>}
  </aside>;
}
