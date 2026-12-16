import { usePinkyLanguage } from "../pinky-language";
import type { ReactNode } from "react";
import { AGENT_KINDS, AGENT_NAMES, permissionAlias, type AgentKind, type ModelCatalogChoice, type PinkyLanguage } from "@palmagent/shared";
import { DEFAULT_OPTION, DEFAULT_PERMISSION, PERMISSIONS } from "../api";
import { effortChoices, modelChoices, type AgentCatalog } from "../model-catalog";
import { SheetBody, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "./ui/sheet";
import { Button } from "./ui/button";
import { SettingsCard, SettingsField, SettingsSelectRow, SettingsDetail } from "./SettingsLayout";
import { SelectItem } from "./ui/select";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group";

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
  children?: ReactNode;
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
  const korean = usePinkyLanguage() === "ko";
  const permissions = korean ? PERMISSIONS[agent].map(option => {
    const copy = permissionCopy[option.value];
    if (!copy) return option;
    return { ...option, label: copy[0], description: agent === "claude" && option.value === "plan"
      ? "파일을 변경하지 않고 살펴본 뒤 수정안을 제안합니다." : copy[1] };
  }) : PERMISSIONS[agent];
  return <SettingsCard divided>
    {onAgentChange && <SettingsField className="flex-wrap">
      <span>{korean ? "에이전트" : "Agent"}</span>
      <AgentPicker label={korean ? "에이전트" : "Agent"} agent={agent} onChange={onAgentChange} />
    </SettingsField>}
    <SettingSelect label={korean ? "모델" : "Model"} value={model} choices={modelChoices(catalog, model)} onChange={onModelChange} />
    {agent !== "antigravity" && <SettingSelect label={korean ? "추론 강도" : "Effort"} value={effort} choices={effortChoices(catalog, model, effort)} onChange={onEffortChange} />}
    {permission === "managed"
      ? <SettingsField><span>{korean ? "권한" : "Permission"}</span><SettingsDetail>{korean ? "Codex에서 관리" : "Managed in Codex"}</SettingsDetail></SettingsField>
      : <SettingSelect label={korean ? "권한" : "Permission"} value={selectablePermission(agent, permission)} choices={permissions} onChange={onPermissionChange} />}
    {children}
  </SettingsCard>;
}

export function AgentSettingsSheetContent({ settings, title = "Configure", description, onCloseAutoFocus }: {
  settings: AgentSettingsProps; title?: string; description?: string; onCloseAutoFocus?: (event: Event) => void;
}) {
  const korean = usePinkyLanguage() === "ko";
  return <SheetContent showClose={false} className="bottom-[var(--keyboard-inset,0px)] max-w-lg"
    {...(!description && { "aria-describedby": undefined })} onCloseAutoFocus={onCloseAutoFocus}>
    <SheetHeader><SheetTitle>{title}</SheetTitle>{description && <SheetDescription>{description}</SheetDescription>}</SheetHeader>
    <SheetBody data-slot="settings-scroll" data-vaul-no-drag><AgentSettings {...settings} /></SheetBody>
    <SheetFooter><SheetClose asChild><Button type="button">{korean ? "완료" : "Done"}</Button></SheetClose></SheetFooter>
  </SheetContent>;
}
