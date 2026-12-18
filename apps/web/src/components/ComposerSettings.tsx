import type { RefObject } from "react";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { AGENT_NAMES } from "@palmagent/shared";
import { ComposerMenu, useComposerMenu } from "@/design-system/product/ComposerMenu";
import { DEFAULT_OPTION, effortChoices, modelChoices } from "../model-choices";
import { AgentSettingsSheetContent, ComposerSettingsMenu, permissionLabel, type AgentSettingsProps } from "./AgentSettings";
import { Button } from "./ui/button";
import { Sheet, SheetTrigger } from "./ui/sheet";

export function ComposerSettings({ settings, expanded, disabled, configure, setConfigure, settingsReadOnly, description, defaultModelLabel, textarea }: {
  settings: AgentSettingsProps; expanded: boolean; disabled?: boolean; configure: boolean; setConfigure(value: boolean): void;
  settingsReadOnly?: string; description?: string; defaultModelLabel?: string; textarea: RefObject<HTMLTextAreaElement | null>;
}) {
  const menu = useComposerMenu();
  const catalog = settings.catalog;
  const model = settings.model === DEFAULT_OPTION
    ? defaultModelLabel ?? AGENT_NAMES[settings.agent]
    : modelChoices(catalog, settings.model).find((m) => m.value === settings.model)?.label ?? settings.model;
  const effort = settings.effort === DEFAULT_OPTION ? "" : effortChoices(catalog, settings.model, settings.effort).find((e) => e.value === settings.effort)?.label ?? settings.effort;
  const permission = permissionLabel(settings.agent, settings.permission);
  const summary = [model, effort, permission].filter(Boolean).join(" · ");
  return <>
    <Sheet open={configure && !settingsReadOnly} onOpenChange={setConfigure} autoFocus>
      <span className="composer-settings min-w-0" inert={!expanded}><SheetTrigger asChild>
        <Button {...menu.trigger} type="button" variant="ghost"
          disabled={disabled || !!settingsReadOnly}
          aria-label={settingsReadOnly ? "Current task settings" : "Configure task settings"}
          title={settingsReadOnly ? `${summary} — ${settingsReadOnly}` : summary}
          shape="pill" className="max-w-full min-w-0 gap-1 px-2">
          <SlidersHorizontal aria-hidden className="hidden @max-[12rem]/commands:block" />
          <span className="contents @max-[12rem]/commands:hidden">
            <span className="truncate">{model}</span>
            {effort && <span className="hidden shrink-0 font-normal text-muted-foreground @min-[18rem]/commands:inline"> · {effort}</span>}
            <span className="hidden shrink-0 font-normal text-muted-foreground @min-[34rem]/commands:inline"> · {permission}</span>
            {!settingsReadOnly && <ChevronDown data-icon="inline-end" />}
          </span>
        </Button>
      </SheetTrigger></span>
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
