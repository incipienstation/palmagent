import { HeaderActions } from "@/design-system/patterns/NavigationHeader";
import { DetailList } from "@/design-system/patterns/DetailList";
import { Inline, Stack, Text } from "@/design-system/primitives/layout";
import { createContext, useContext, type ComponentProps, type MouseEventHandler, type ReactNode, type Ref } from "react";
import { createPortal } from "react-dom";
import { Gamepad2, PanelLeftClose, PanelLeftOpen, Settings, SquarePen, type LucideIcon } from "lucide-react";
import { cn } from "../lib/utils";
import { IconButton } from "./ui/button";
import { ScrollArea } from "./ui/scroll-area";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

export type Destination = {
  label: string; icon: LucideIcon; active: boolean; attention?: boolean; onClick: MouseEventHandler<HTMLButtonElement>;
};

// Let a view put its existing selection controls in the dock without a second data owner.
export const NavigationTarget = createContext<HTMLDivElement | null>(null);

export function NavigationPortal({ children }: { children: ReactNode }) {
  const target = useContext(NavigationTarget);
  return target && createPortal(children, target);
}

export function NavigationPanel(props: ComponentProps<typeof DetailList>) {
  return <NavigationPortal><DetailList {...props} /></NavigationPortal>;
}

function RailButton({ label, icon: Icon, active, attention, onClick }: Destination) {
  return <Tooltip>
    <TooltipTrigger asChild>
      <IconButton variant={active ? "selected" : "ghost"} shape="control" className="relative" onClick={onClick}
        aria-label={label} aria-current={active ? "page" : undefined} aria-description={attention ? "Tasks need attention" : undefined}>
        <Icon />
        {attention && <span className="absolute top-1 right-1 size-2 rounded-full bg-warning" />}
      </IconButton>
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
  const toggle = <IconButton ref={toggleRef} size="default" aria-label={label}
    title={label} aria-expanded={expanded} onClick={onToggle}><ToggleIcon /></IconButton>;
  return <aside data-pds-density="compact" data-app-navigation aria-label="Space navigation"
    className={cn("group/dock flex h-full shrink-0 bg-card/60 pt-[var(--safe-top)] pb-[var(--safe-bottom)]", panel && "w-(--pds-navigation-width) border-r lg:w-(--pds-navigation-wide)")}>
    <div className="flex w-(--pds-rail-width) shrink-0 flex-col items-center">
      <div className="flex h-14 shrink-0 items-center" title={collapsed ? undefined : "Palmagent"}>{collapsed ? toggle : logo}</div>
      <ScrollArea className="w-full flex-1">
        <Stack asChild align="center" gap="related" className="py-1"><nav aria-label="Main navigation">
          {destinations.map(item => <RailButton key={item.label} {...item} />)}
          {onArcade && <RailButton label="Arcade" icon={Gamepad2} active={false} onClick={onArcade} />}
        </nav></Stack>
      </ScrollArea>
      <IconButton ref={settingsRef} shape="control" className="my-2" title="Settings" aria-label="Settings"
        onClick={event => onSettings(event.currentTarget)}><Settings /></IconButton>
    </div>
    {panel && <div className="pds-menu-step flex min-w-0 flex-1 flex-col">
      <Inline gap="related" className="h-14 shrink-0 pr-2 pl-4">
        <Text variant="reading" weight="semibold" lines={1} className="flex-1">{title}</Text>
        <HeaderActions>
          {newAction && <IconButton size="default" aria-label={newAction.label} title={newAction.label}
            onClick={newAction.onClick}><SquarePen /></IconButton>}
          {toggle}
        </HeaderActions>
      </Inline>
      {panel}
    </div>}
  </aside>;
}
