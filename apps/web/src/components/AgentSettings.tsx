import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { AGENT_KINDS, AGENT_NAMES, permissionAlias, type AgentKind, type ModelCatalogChoice } from "@palmagent/shared";
import { DEFAULT_OPTION, DEFAULT_PERMISSION, PERMISSIONS } from "../api";
import { effortChoices, modelChoices, type AgentCatalog } from "../model-catalog";
import { SheetBody, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "./ui/sheet";
import { Button } from "./ui/button";
import { FieldGroup } from "./ui/field";
import { SettingsField, SettingsLabel } from "./SettingsLayout";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group";

export function selectablePermission(agent: AgentKind, value: string): string {
  return PERMISSIONS[agent].some((option) => option.value === value) ? value : DEFAULT_PERMISSION[agent];
}

export function permissionLabel(agent: AgentKind, value: string): string {
  if (value === "managed") return "Managed in Codex";
  const nativeValue = permissionAlias(agent, value);
  return PERMISSIONS[agent].find((option) => option.value === nativeValue)?.label ?? value;
}

export interface AgentSettingsProps {
  catalog: AgentCatalog;
  agent: AgentKind;
  onAgentChange?: (agent: AgentKind) => void;
  model: string;
  onModelChange: (value: string) => void;
  effort: string;
  onEffortChange: (value: string) => void;
  permission: string;
  onPermissionChange: (value: string) => void;
  children?: ReactNode;
}

const row = "grid grid-cols-[5.25rem_minmax(0,1fr)] min-h-11 items-center gap-3 py-0";

type Choice = ModelCatalogChoice & { description?: string; danger?: boolean };

function SettingSelect({ label, value, choices, onChange }: {
  label: string;
  value: string;
  choices: Choice[];
  onChange: (value: string) => void;
}) {
  const id = useId();
  return <SettingsField className={row}>
    <SettingsLabel htmlFor={id}>{label}</SettingsLabel>
    <Select value={value} onValueChange={v => v && onChange(v)}>
      <SelectTrigger id={id} className="min-w-0"><SelectValue /></SelectTrigger>
      <SelectContent align="end" className="max-w-[var(--radix-select-content-available-width)]">
        <SelectGroup>{choices.map((choice, index) => {
          const name = choice.value === DEFAULT_OPTION ? "Default" : choice.label;
          const descriptionId = choice.description ? `${id}-description-${index}` : undefined;
          return <SelectItem key={choice.value} value={choice.value} textValue={name}
            aria-describedby={descriptionId} className="wrap-anywhere"
            description={choice.description && <span id={descriptionId}>{choice.description}</span>}>
            {name}{choice.danger && <span className="text-destructive"> · High risk</span>}
          </SelectItem>;
        })}</SelectGroup>
      </SelectContent>
    </Select>
  </SettingsField>;
}

export function AgentPicker({ label, agent, onChange }: { label: string; agent: AgentKind; onChange(agent: AgentKind): void }) {
  return <ToggleGroup type="single" aria-label={label} value={agent} onValueChange={value => {
    const next = AGENT_KINDS.find(item => item === value);
    if (next) onChange(next);
  }}>
    {AGENT_KINDS.map(a => <ToggleGroupItem key={a} value={a}>{AGENT_NAMES[a]}</ToggleGroupItem>)}
  </ToggleGroup>;
}

export function AgentSettings({ agent, onAgentChange, catalog, model, onModelChange, effort, onEffortChange,
  permission, onPermissionChange, children }: AgentSettingsProps) {
  return <FieldGroup className="gap-2">
    {onAgentChange && <SettingsField className={cn(row, "@max-xs/field-group:grid-cols-1 @max-xs/field-group:gap-2")}>
      <span>Agent</span>
      <AgentPicker label="Agent" agent={agent} onChange={onAgentChange} />
    </SettingsField>}
    <SettingSelect label="Model" value={model} choices={modelChoices(catalog, model)} onChange={onModelChange} />
    {agent !== "antigravity" && <SettingSelect label="Effort" value={effort} choices={effortChoices(catalog, model, effort)} onChange={onEffortChange} />}
    {permission === "managed"
      ? <SettingsField className={row}><span>Permission</span><span className="text-sm text-muted-foreground">Managed in Codex</span></SettingsField>
      : <SettingSelect label="Permission" value={selectablePermission(agent, permission)} choices={PERMISSIONS[agent]} onChange={onPermissionChange} />}
    {children}
  </FieldGroup>;
}

export function AgentSettingsSheetContent({ settings, title = "Configure", description, onCloseAutoFocus }: {
  settings: AgentSettingsProps; title?: string; description?: string; onCloseAutoFocus?: (event: Event) => void;
}) {
  return <SheetContent showClose={false} className="bottom-[var(--keyboard-inset,0px)] max-w-lg"
    {...(!description && { "aria-describedby": undefined })} onCloseAutoFocus={onCloseAutoFocus}>
    <SheetHeader><SheetTitle>{title}</SheetTitle>{description && <SheetDescription>{description}</SheetDescription>}</SheetHeader>
    <SheetBody data-slot="settings-scroll" data-vaul-no-drag><AgentSettings {...settings} /></SheetBody>
    <SheetFooter><SheetClose asChild><Button type="button">Done</Button></SheetClose></SheetFooter>
  </SheetContent>;
}
