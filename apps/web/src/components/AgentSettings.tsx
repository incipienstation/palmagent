import { BackButton } from "@/design-system/patterns/BackButton";
import { usePinkyLanguage } from "../pinky-language";
import { Button } from "./ui/button";
import { ChevronRight } from "lucide-react";
import { OptionItem, OptionList } from "@/design-system/patterns/OptionList";
import { useLayoutEffect, useRef, useState } from "react";
import { DEFAULT_PERMISSION, PERMISSIONS, permissionAlias, type AgentKind, type ModelCatalogChoice, type PinkyLanguage } from "@palmagent/shared";
import { DEFAULT_OPTION, effortChoices, modelChoices, type AgentCatalog } from "../model-choices";
import { SheetContent } from "./ui/sheet";
import { FormOverlay } from "@/design-system/patterns/FormOverlay";
import type { FocusReturn } from "@/design-system/patterns/FocusReturn";
import { SettingsCard, SettingsField, SettingsSelectRow, SettingsSwitchRow, SettingsDetail } from "./SettingsLayout";
import { SelectItem } from "./ui/select";
import { AgentPicker } from "./AgentPicker";

export function selectablePermission(agent: AgentKind, value: string): string {
  return PERMISSIONS[agent].some((option) => option.value === value) ? value : DEFAULT_PERMISSION[agent];
}

const permissionCopy: Record<string, [string, string]> = {
  "cli-default": ["기본값", "로컬 CLI에 설정한 권한을 사용합니다."],
  "accept-edits": ["편집 허용", "확인 없이 작업 공간 파일을 편집합니다."],
  "plan": ["계획", "변경을 실행하기 전에 계획을 세웁니다."],
  "dangerously-skip-permissions": ["권한 검사 생략", "도구의 모든 권한 요청을 자동으로 승인합니다."],
  "auto": ["자동", "Claude가 자동 실행할 수 있는 저위험 작업을 결정합니다."],
  "acceptEdits": ["편집 허용", "작업 공간의 편집은 자동 적용하고 다른 도구에는 권한 검사를 적용합니다."],
  "manual": ["수동", "권한이 필요한 도구는 실행 전에 확인합니다."],
  "dontAsk": ["사전 허용만", "미리 허용하지 않은 작업은 묻지 않고 거부합니다."],
  "bypassPermissions": ["권한 검사 생략", "이 세션에서 권한 검사를 생략합니다."],
  "read-only": ["읽기 전용", "파일을 읽을 수 있으며 작업 공간에 쓰지는 않습니다."],
  "workspace-write": ["작업 공간", "샌드박스 안의 작업 공간 파일을 편집합니다."],
  "danger-full-access": ["전체 접근", "파일 시스템 샌드박스를 해제합니다."],
};

export function permissionLabel(agent: AgentKind, value: string, language: PinkyLanguage = "en"): string {
  if (value === "managed") return language === "ko" ? "Codex에서 관리" : "Managed in Codex";
  const nativeValue = permissionAlias(agent, value);
  if (language === "ko" && permissionCopy[nativeValue]) return permissionCopy[nativeValue][0];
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
  worktree?: { checked: boolean; disabled?: boolean; onCheckedChange(value: boolean): void };
}

type Choice = ModelCatalogChoice & { description?: string; danger?: boolean };

function SettingSelect({ label, value, choices, onChange }: {
  label: string;
  value: string;
  choices: Choice[];
  onChange: (value: string) => void;
}) {
  const korean = usePinkyLanguage() === "ko";
  return <SettingsSelectRow label={label} align="end" value={value} onValueChange={v => v && onChange(v)}>
    {choices.map(choice => {
      const name = choice.value === DEFAULT_OPTION ? (korean ? "기본값" : "Default") : choice.label;
      return <SelectItem key={choice.value} value={choice.value} textValue={name}
        className="wrap-anywhere" description={choice.description}>
        {name}{choice.danger && <span className="text-destructive"> · {korean ? "높은 위험" : "High risk"}</span>}
      </SelectItem>;
    })}
  </SettingsSelectRow>;
}

function permissionChoices(agent: AgentKind, korean: boolean) {
  return korean ? PERMISSIONS[agent].map(option => {
    const copy = permissionCopy[option.value];
    if (!copy) return option;
    return { ...option, label: copy[0], description: agent === "claude" && option.value === "plan"
      ? "파일을 변경하지 않고 살펴본 뒤 수정안을 제안합니다." : copy[1] };
  }) : PERMISSIONS[agent];
}

export function ComposerSettingsMenu({ settings, close }: { settings: AgentSettingsProps; close(): void }) {
  const korean = usePinkyLanguage() === "ko";
  const { agent, catalog, model, effort, permission } = settings;
  const [page, setPage] = useState<"model" | "permission">();
  const back = useRef<HTMLButtonElement>(null);
  const modelLink = useRef<HTMLButtonElement>(null);
  const permissionLink = useRef<HTMLButtonElement>(null);
  const focusAfterStep = useRef<"back" | "model" | "permission" | undefined>(undefined);
  useLayoutEffect(() => {
    // A keyboard step replaces the focused button. A tap may be keeping the
    // IME open, in which case focus must stay in the editor.
    const target = focusAfterStep.current;
    if (target) ({ back, model: modelLink, permission: permissionLink })[target].current?.focus({ preventScroll: true });
    focusAfterStep.current = undefined;
  }, [page]);
  const models = modelChoices(catalog, model);
  const modelName = korean ? "모델" : "Model";
  const permissionName = korean ? "권한" : "Permission";
  const selected = page ?? (agent === "antigravity" ? "model" : "effort");
  const { title, choices, value, change } = {
    model: { title: modelName, choices: models, value: model, change: settings.onModelChange },
    permission: { title: permissionName, choices: permissionChoices(agent, korean), value: selectablePermission(agent, permission), change: settings.onPermissionChange },
    effort: { title: korean ? "추론 강도" : "Effort", choices: effortChoices(catalog, model, effort), value: effort, change: settings.onEffortChange },
  }[selected];
  function name(choice: Choice) {
    if (choice.value === DEFAULT_OPTION) return korean ? "기본값" : "Default";
    if (selected !== "effort") return choice.label;
    return choice.label === "xhigh" ? "Extra High" : choice.label.charAt(0).toUpperCase() + choice.label.slice(1);
  }
  const current = models.find(item => item.value === model);
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = list.current;
    if (!box) return;
    const chosen = box.querySelector<HTMLElement>('[aria-selected="true"]');
    if (chosen) {
      // Keep the selected row in this scrollport without moving the document
      // or stealing focus from the editor when the keyboard is up.
      const center = () => {
        const row = chosen.getBoundingClientRect();
        const previous = chosen.previousElementSibling?.getBoundingClientRect();
        const height = box.clientHeight;
        const centered = row.top - Math.max(0, height - row.height) / 2;
        // On a short screen, avoid showing a description without its label.
        const top = previous && row.bottom - previous.top <= height ? Math.min(centered, previous.top) : centered;
        box.scrollTop += top - box.getBoundingClientRect().top;
      };
      center();
      const observer = new ResizeObserver(center);
      observer.observe(box);
      return () => observer.disconnect();
    }
  }, [selected, value]);

  function detail(target: "model" | "permission", label: string, value: string, disabled = false) {
    return <Button type="button" variant="ghost" className="h-auto min-h-(--pds-control-height) justify-between gap-2 px-3 text-left"
      ref={target === "model" ? modelLink : permissionLink} disabled={disabled} onClick={event => {
        if (!event.detail) focusAfterStep.current = "back";
        setPage(target);
      }}>
      {label}<span className="ml-auto truncate font-normal text-muted-foreground" title={value}>{value}</span>
      {!disabled && <ChevronRight />}
    </Button>;
  }
  return <>
    {page ? <div className="flex shrink-0 items-center">
      <BackButton ref={back} aria-label={korean ? "뒤로" : "Back"} onClick={event => {
        if (!event.detail) focusAfterStep.current = page;
        setPage(undefined);
      }} />
      <span className="text-sm font-semibold">{title}</span>
    </div>
      : <span className="px-3 pt-1 text-sm text-muted-foreground">{title}</span>}
    <div ref={list} key={selected} className="pds-menu-step min-h-12 overflow-y-auto overscroll-contain scroll-fade-y">
      <OptionList label={title} selection={{ value, onChange: (next: string) => { change(next); close(); } }}>
        {choices.map((choice: Choice) => <OptionItem key={choice.value} value={choice.value} description={choice.description}
          label={<>{name(choice)}{choice.danger && <span className="text-destructive"> · {korean ? "높은 위험" : "High risk"}</span>}</>} />)}
      </OptionList>
    </div>
    {!page && <div className="flex shrink-0 flex-col border-t pt-1">
      {agent !== "antigravity" && detail("model", modelName, current && current.value !== DEFAULT_OPTION ? current.label : korean ? "기본값" : "Default")}
      {detail("permission", permissionName, permissionLabel(agent, permission, korean ? "ko" : "en"), permission === "managed")}
      {settings.worktree && <div className="px-3">
        <SettingsSwitchRow label="Isolated worktree" id="dispatch-isolation" {...settings.worktree} />
      </div>}
    </div>}
  </>;
}

export function ModelSetting({ catalog, model, onModelChange }: AgentSettingsProps) {
  const ko = usePinkyLanguage() === "ko";
  return <SettingSelect label={ko ? "모델" : "Model"} value={model} choices={modelChoices(catalog, model)} onChange={onModelChange} />;
}

export function EffortSetting({ catalog, model, effort, onEffortChange }: AgentSettingsProps) {
  const ko = usePinkyLanguage() === "ko";
  return <SettingSelect label={ko ? "추론 강도" : "Effort"} value={effort} choices={effortChoices(catalog, model, effort)} onChange={onEffortChange} />;
}

export function PermissionSetting({ agent, permission, onPermissionChange }: AgentSettingsProps) {
  const ko = usePinkyLanguage() === "ko";
  return permission === "managed"
    ? <SettingsField><span>{ko ? "권한" : "Permission"}</span><SettingsDetail>{ko ? "Codex에서 관리" : "Managed in Codex"}</SettingsDetail></SettingsField>
    : <SettingSelect label={ko ? "권한" : "Permission"} value={selectablePermission(agent, permission)} choices={permissionChoices(agent, ko)} onChange={onPermissionChange} />;
}

export function AgentSettings(settings: AgentSettingsProps) {
  const { agent, onAgentChange, worktree } = settings;
  const korean = usePinkyLanguage() === "ko";
  return <SettingsCard divided>
    {onAgentChange && <SettingsField className="flex-wrap">
      <span>{korean ? "에이전트" : "Agent"}</span>
      <AgentPicker label={korean ? "에이전트" : "Agent"} agent={agent} onChange={onAgentChange} />
    </SettingsField>}
    <ModelSetting {...settings} />
    {agent !== "antigravity" && <EffortSetting {...settings} />}
    <PermissionSetting {...settings} />
    {worktree && <SettingsSwitchRow label="Isolated worktree" id="dispatch-isolation" {...worktree}
      description="Run in a separate branch and worktree." />}
  </SettingsCard>;
}

export function AgentSettingsSheetContent({ settings, title = "Configure", description, returnFocus, onCloseAutoFocus }: {
  settings: AgentSettingsProps; title?: string; description?: string; returnFocus?: FocusReturn; onCloseAutoFocus?: (event: Event) => void;
}) {
  const korean = usePinkyLanguage() === "ko";
  return <SheetContent showClose={false} className="max-w-lg" returnFocus={returnFocus}
    {...(!description && { "aria-describedby": undefined })} onCloseAutoFocus={onCloseAutoFocus}>
    <FormOverlay title={title} description={description} action={korean ? "완료" : "Done"}>
      <AgentSettings {...settings} />
    </FormOverlay>
  </SheetContent>;
}
