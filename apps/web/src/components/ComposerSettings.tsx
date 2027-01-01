import type { RefObject } from "react";
import { ChevronDown, ShieldAlert, SlidersHorizontal } from "lucide-react";
import { AGENT_NAMES, PERMISSIONS, permissionAlias } from "@palmagent/shared";
import { cn } from "@/shared/lib/utils";
import { useDesktop } from "@/shared/ui/interaction/useDesktop";
import { ComposerMenu, useComposerMenu } from "@/design-system/product/ComposerMenu";
import { DEFAULT_OPTION, effortChoices, modelChoices } from "../model-choices";
import { AgentSettingsSheetContent, ComposerSettingsMenu, permissionLabel, type AgentSettingsProps } from "./AgentSettings";
import { Button, IconButton } from "@/shared/ui/button";
import { Sheet, SheetTrigger } from "@/shared/ui/sheet";

export function useSettingsMenu() {
  return useComposerMenu(useDesktop());
}

export function ComposerSettings({ menu, settings, expanded, disabled, configure, setConfigure, settingsReadOnly, description, defaultModelLabel, textarea }: {
  menu: ReturnType<typeof useSettingsMenu>; settings: AgentSettingsProps; expanded: boolean; disabled?: boolean; configure: boolean; setConfigure(value: boolean): void;
  settingsReadOnly?: string; description?: string; defaultModelLabel?: string; textarea: RefObject<HTMLTextAreaElement | null>;
}) {
  const catalog = settings.catalog;
  const model = settings.model === DEFAULT_OPTION
    ? defaultModelLabel ?? AGENT_NAMES[settings.agent]
    : modelChoices(catalog, settings.model).find((m) => m.value === settings.model)?.label ?? settings.model;
  const effort = settings.effort === DEFAULT_OPTION ? "" : effortChoices(catalog, settings.model, settings.effort).find((e) => e.value === settings.effort)?.label ?? settings.effort;
  const permission = permissionLabel(settings.agent, settings.permission);
  const highRisk = PERMISSIONS[settings.agent].some(option =>
    option.value === permissionAlias(settings.agent, settings.permission) && option.danger);
  const summary = [model, effort, permission].filter(Boolean).join(" · ");
  const quick = menu.direct && !settingsReadOnly;
  const choices = <Button {...menu.trigger} type="button" variant="ghost" disabled={disabled || !!settingsReadOnly}
    aria-label={settingsReadOnly ? "Current task settings" : quick ? "Change model or effort" : "Configure task settings"}
    aria-haspopup="dialog" aria-expanded={menu.open || configure}
    title={settingsReadOnly ? `${summary} — ${settingsReadOnly}` : summary}
    shape="pill" className="max-w-full min-w-0 shrink gap-1 px-1.5 @max-[11rem]/commands:min-w-(--pds-touch)">
    {highRisk && <ShieldAlert role="img" aria-label={permission} className="text-destructive" />}
    {!quick && !highRisk && <SlidersHorizontal className="hidden @max-[11rem]/commands:block" />}
    <span className={cn("truncate", !quick && "@max-[11rem]/commands:hidden")}>{model}</span>
    {effort && <span className="hidden shrink-0 font-normal text-muted-foreground @min-[13.5rem]/commands:inline"> · {effort}</span>}
    <span className="hidden shrink-0 font-normal text-muted-foreground @min-[34rem]/commands:inline"> · {permission}</span>
    {!settingsReadOnly && <ChevronDown className={quick ? undefined : "@max-[11rem]/commands:hidden"} data-icon="inline-end" />}
  </Button>;
  return <>
    <Sheet open={configure && !settingsReadOnly} onOpenChange={setConfigure} autoFocus>
      <span className="composer-settings min-w-0 items-center" inert={!expanded && !menu.open}>
        {quick && choices}
        <SheetTrigger asChild>
          {quick ? <IconButton size="default" disabled={disabled}
            aria-label="Configure task settings" title={`Configure task settings · ${permission}`}>
            <SlidersHorizontal />
          </IconButton> : choices}
        </SheetTrigger>
      </span>
      <AgentSettingsSheetContent settings={settings} description={description} onCloseAutoFocus={event => {
        // Dismissal can finish after the user has already returned to the draft.
        if (document.activeElement === textarea.current) event.preventDefault();
      }} />
    </Sheet>
    <ComposerMenu menu={menu} label="Configure" compact>
      <ComposerSettingsMenu settings={settings} close={() => menu.setOpen(false)} />
    </ComposerMenu>
  </>;
}
