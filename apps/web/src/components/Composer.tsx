import { OptionItem, OptionList } from "@/design-system/patterns/OptionList";
import { AGENT_NAMES, PINKY_WORKSPACE_ID } from "@palmagent/shared";
import { Pending } from "@/components/ui/spinner";
import { VoiceWaveform } from "./VoiceWaveform";
import { ComposerAction } from "./ComposerPrimitives";
import { ComposerField, useComposerLayout } from "@/design-system/product/ComposerField";
import { usePinkyLanguage } from "../pinky-language";
import { useVoiceInput } from "../use-voice-input";
import { Alert } from "./ui/alert";
import { useRef, useState, type ReactNode } from "react";
import { ChevronDown, Loader2, Mic, SlidersHorizontal, Square } from "lucide-react";
import { SkillChips } from "./SkillChips";
import { SkillMenu, SkillTrigger, useSkillPicker } from "./SkillPicker";
import { Popover, PopoverAnchor } from "./ui/popover";
import type { SkillContext, SkillSelection } from "@palmagent/shared";
import { DEFAULT_OPTION } from "../api";
import { effortChoices, modelChoices } from "../model-catalog";
import { useUpdateState } from "../update-state";
import { AttachmentMenu, AttachmentTray, type useImageAttachments } from "./Attachments";
import { Button } from "./ui/button";
import { InputGroupAddon } from "./ui/input-group";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "./ui/sheet";
import { AgentSettingsSheetContent, permissionLabel, type AgentSettingsProps } from "./AgentSettings";

export function Composer({ id, compact, value, onChange, placeholder, label, action, onSend, onStop, stopping, stopLabel = "Stop", busy, disabled, sendDisabled,
  attachments, settings, description, defaultModelLabel, controls, header, settingsReadOnly, target, skills, onSkillsChange, commandActive, voiceScope = id }: {
  id: string;
  compact?: boolean;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  label: string;
  action: string;
  onSend?: () => void;
  onStop?: () => void;
  stopping?: boolean;
  stopLabel?: string;
  busy?: boolean;
  disabled?: boolean;
  sendDisabled?: boolean;
  attachments: ReturnType<typeof useImageAttachments>;
  settings: AgentSettingsProps;
  defaultModelLabel?: string;
  description: string;
  controls?: ReactNode;
  header?: ReactNode;
  settingsReadOnly?: string;
  voiceScope?: string;
  target?: { repoId: string; taskId?: string; accountId?: string };
  skills?: SkillSelection[];
  onSkillsChange?: (skills: SkillSelection[]) => void;
  /** A built-in command owns the slash token and submission. */
  commandActive?: boolean;
}) {
  const language = usePinkyLanguage();
  const ko = compact && language === "ko";
  const [configure, setConfigure] = useUpdateState(`composer:${id}:configure`, false);
  const [menuOpen, setMenuOpen] = useState(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const context: SkillContext | undefined = target && (target.taskId ? { taskId: target.taskId } : { ...target, agent: settings.agent });
  const skillContext = settings.agent === "antigravity" || context?.repoId === PINKY_WORKSPACE_ID ? undefined : context;
  const composing = useRef(false);
  const catalog = settings.catalog;
  const picker = useSkillPicker({ value, onChange, context: skillContext, onSelect: onSkillsChange, textarea, disabled: disabled || busy || commandActive });
  const latest = useRef({ value, onChange }); latest.current = { value, onChange };
  const voice = useVoiceInput(context, settings.agent, target?.repoId, voiceScope, !!(disabled || busy), text => {
    const draft = latest.current.value;
    const next = draft + (draft && !/\s$/.test(draft) ? " " : "") + text;
    latest.current.value = next; latest.current.onChange(next);
  }, () => !composing.current);
  const hasDraft = !!value.trim() || attachments.images.length > 0 || !!skills?.length;
  const compactVoice = voice.active && !hasDraft;
  const cannotSend = voice.active || disabled || busy || sendDisabled || attachments.preparing || !hasDraft;
  const needsToolbar = voice.active || !!voice.error || picker.open || !!header || configure || (!compact && menuOpen) || attachments.preparing;
  const layout = useComposerLayout(textarea, {
    hasDraft, forceExpanded: needsToolbar,
    allowInline: compact && !skills?.length && !attachments.images.length,
  });
  const model = settings.model === DEFAULT_OPTION
    ? defaultModelLabel ?? AGENT_NAMES[settings.agent]
    : modelChoices(catalog, settings.model).find((m) => m.value === settings.model)?.label ?? settings.model;
  const effort = settings.effort === DEFAULT_OPTION ? "" : effortChoices(catalog, settings.model, settings.effort).find((e) => e.value === settings.effort)?.label ?? settings.effort;
  const permission = permissionLabel(settings.agent, settings.permission);
  const voiceLabel = voice.active
    ? (ko ? "음성 입력 중지" : "Stop voice input")
    : (ko ? "음성 입력 시작" : "Start voice input");

  return <Popover open={picker.open} onOpenChange={open => { if (!open) picker.close(); }}><PopoverAnchor asChild><ComposerField
    aria-label={ko ? "메시지 입력창" : "Message composer"} layout={layout} pending={busy || stopping}
    data-voice="true" data-voice-active={voice.active}
    input={{
      textarea, composing, hidden: compactVoice, id, "aria-label": label, value, placeholder, disabled: disabled || busy,
      cannotSend, onSend, submitOnEnter: !controls,
      onChange: e => { onChange(e.target.value); picker.cursor(e.target, true); }, onPaste: attachments.onPaste,
      onSelect: e => picker.cursor(e.currentTarget),
      "aria-autocomplete": skillContext ? "list" : undefined, "aria-controls": picker.open && picker.matches.length && !picker.loading ? picker.id : undefined,
      "aria-haspopup": skillContext ? "listbox" : undefined,
      "aria-activedescendant": picker.open && picker.matches.length && !picker.loading ? `${picker.id}-${picker.selected}` : undefined,
      onKeyDown: event => { if (!event.defaultPrevented) picker.keyDown(event); },
    }}
    leading={<>
      <AttachmentMenu language={compact ? language : undefined} open={menuOpen} onOpenChange={setMenuOpen} disabled={disabled || busy || attachments.preparing}
        preparing={attachments.preparing} onAdd={(files) => void attachments.addFiles(files)}
        voiceActive={voice.active} onCancelVoice={voice.cancel} />
      {!voice.active && skillContext && onSkillsChange && <span className="composer-skill" inert={!layout.expanded}>
        <SkillTrigger onClick={picker.trigger} disabled={disabled || busy} open={picker.open} />
      </span>}
    </>}
    actions={<>
      {voice.state === "starting" && <span role="status" className="mr-auto text-xs text-muted-foreground"><Pending>{ko ? "마이크 여는 중…" : "Opening microphone"}</Pending></span>}
      {(voice.state === "recording" || voice.state === "stopping") && <VoiceWaveform levels={voice.meter} />}
      <Sheet open={configure && !settingsReadOnly} onOpenChange={setConfigure} autoFocus>
        {!compact && !voice.active && <span className="composer-settings min-w-0" inert={!layout.expanded}><SheetTrigger asChild>
          <Button type="button" variant="ghost"
            disabled={disabled || busy || !!settingsReadOnly}
            aria-label={settingsReadOnly ? "Current task settings" : "Configure task settings"}
            title={settingsReadOnly ? `${model}${effort ? ` · ${effort}` : ""} · ${permission} — ${settingsReadOnly}` : `${model}${effort ? ` · ${effort}` : ""} · ${permission}`}
            shape="pill" className="max-w-full min-w-0 gap-1 px-2">
            <SlidersHorizontal aria-hidden className="hidden @max-[12rem]/commands:block" />
            <span className="contents @max-[12rem]/commands:hidden">
              <span className="truncate">{model}</span>
              {effort && <span className="shrink-0 font-normal text-muted-foreground"> · {effort}</span>}
              <span className="hidden shrink-0 font-normal text-muted-foreground sm:inline"> · {permission}</span>
              {!settingsReadOnly && <ChevronDown data-icon="inline-end" />}
            </span>
          </Button>
        </SheetTrigger></span>}
        <AgentSettingsSheetContent settings={settings} description={description} onCloseAutoFocus={event => {
          // Dismissal can finish after the user has already returned to the draft.
          if (document.activeElement === textarea.current) event.preventDefault();
        }} />
      </Sheet>
      <Button type="button" variant={voice.active ? "secondary" : "ghost"} size="icon-lg"
        className="shrink-0" aria-label={voiceLabel} title={voiceLabel}
        aria-pressed={voice.active} disabled={disabled || busy || !context || voice.loading || voice.state === "stopping"} onClick={() => { setMenuOpen(false); setConfigure(false); picker.close(); voice.toggle(); }}>
        {voice.state === "stopping" ? <Loader2 className="motion-safe:animate-spin" /> : voice.active ? <Square /> : <Mic />}
      </Button>
      {voice.prompt && <Sheet open onOpenChange={open => { if (!open) voice.prompt?.close(); }}>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>{ko ? "음성 입력 계정" : "Voice input account"}</SheetTitle>
            <SheetDescription>{ko ? "받아쓰기에 사용할 Codex 계정을 선택하세요. 이 기기의 모든 에이전트에서 음성 입력에 이 계정을 사용합니다." : "Choose a Codex account to start dictation. This device will use it for voice input across all agents."}</SheetDescription>
          </SheetHeader>
          <SheetBody className="flex flex-col gap-2">
            {voice.prompt.unavailable && <p className="wrap-anywhere">{ko ? `${voice.prompt.unavailable} 계정을 사용할 수 없어요.` : `${voice.prompt.unavailable} is unavailable.`}</p>}
            {voice.prompt.options.length > 0 && <OptionList label={ko ? "음성 입력 계정" : "Voice input account"}>
              {voice.prompt.options.map(a => <OptionItem key={a.id} start={<Mic />} label={a.name} onSelect={() => voice.toggle(a.id)} />)}
            </OptionList>}
            {voice.prompt.retry ? <Button onClick={voice.prompt.retry}>{ko ? "계정 다시 불러오기" : "Retry loading accounts"}</Button> :
              !voice.prompt.options.length && <p>{ko ? "Settings → Coding accounts에서 Codex 프로필을 확인하세요." : "Check your Codex profiles in Settings → Coding accounts."}</p>}
          </SheetBody>
        </SheetContent>
      </Sheet>}
      {onStop && <ComposerAction stop aria-label={stopLabel} title={stopping ? (ko ? "중지 중…" : "Stopping…") : stopLabel}
        disabled={stopping} onClick={onStop} />}
      {controls ? <fieldset disabled={voice.active} className="min-w-0 shrink-0 disabled:opacity-40">{controls}</fieldset> : !onStop &&
        <ComposerAction type={onSend ? "button" : "submit"} onClick={onSend} aria-label={action} title={action}
          disabled={cannotSend} busy={busy} />}
    </>}>
    {(voice.state === "recording" || voice.state === "stopping") && <span role="status" className="sr-only">{voice.state === "stopping" ? (ko ? "음성 변환 마무리 중…" : "Finishing transcription…") : (ko ? "녹음 중…" : "Recording…")}</span>}
    {voice.error && <InputGroupAddon align="block-start" className="px-3">
      <Alert variant="destructive">{voice.error}</Alert>
    </InputGroupAddon>}
    {!!skills?.length && <InputGroupAddon align="block-start" className="px-3 pt-2">
      <SkillChips skills={skills} disabled={disabled || busy} onRemove={onSkillsChange && (() => {
        onSkillsChange([]);
        textarea.current?.focus();
      })} />
    </InputGroupAddon>}
    {header && <InputGroupAddon align="block-start" className="px-3">{header}</InputGroupAddon>}
    {attachments.images.length > 0 && <InputGroupAddon align="block-start" className="px-3 pt-2">
      <AttachmentTray language={compact ? language : undefined} images={attachments.images} disabled={busy} onRemove={attachments.remove} />
    </InputGroupAddon>}
  </ComposerField></PopoverAnchor><SkillMenu picker={picker} textarea={textarea} /></Popover>;
}
