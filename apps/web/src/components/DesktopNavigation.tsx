import { HeaderActions } from "@/shared/ui/navigation-header";
import { Inline, Stack, Text } from "@/shared/ui/primitives/layout";
import type { MouseEventHandler, ReactNode, Ref } from "react";
import { Gamepad2, PanelLeftClose, PanelLeftOpen, Settings, SquarePen, type LucideIcon } from "lucide-react";
import { cn } from "@/shared/lib/utils";
import { IconButton } from "@/shared/ui/button";
import { ScrollArea } from "@/shared/ui/scroll-area";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/shared/ui/tooltip";

export type Destination = {
  label: string; icon: LucideIcon; active: boolean; attention?: boolean; onClick: MouseEventHandler<HTMLButtonElement>;
};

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
