import { useSendShortcut } from "@/SendShortcutProvider";
import { OptionItem, OptionList } from "@/shared/ui/patterns/OptionList";
import { PINKY_WORKSPACE_ID } from "@palmagent/shared";
import { Pending, Spinner } from "@/shared/ui/spinner";
import { VoiceWaveform } from "./VoiceWaveform";
import { ComposerAction, SkillTrigger } from "@/components/ComposerPrimitives";
import { SendControl, type DeliveryChoice } from "@/components/SendControl";
import { QueueEditHeader } from "@/design-system/product/MessageQueue";
import { ComposerField, useComposerLayout } from "@/design-system/product/ComposerField";
import { usePinkyLanguage } from "@/pinky-language";
import { useVoiceInput } from "../model/use-voice-input";
import { Alert } from "@/shared/ui/alert";
import { useRef, useState, type ReactNode } from "react";
import { Mic, Square } from "lucide-react";
import { SkillChips } from "@/components/SkillChips";
import { SkillMenu, useSkillPicker } from "./SkillPicker";
import { Popover, PopoverAnchor } from "@/shared/ui/popover";
import type { SkillContext, SkillSelection } from "@palmagent/shared";
import { ComposerSettings, useSettingsMenu } from "@/components/ComposerSettings";
import { useUpdateState } from "@/update-state";
import { hasMessageContent } from "@/hooks/useDraft";
import { AttachmentMenu, AttachmentTray } from "./Attachments";
import type { useImageAttachments } from "../model/useImageAttachments";
import { Button, IconButton } from "@/shared/ui/button";
import { InputGroupAddon } from "@/shared/ui/input-group";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/shared/ui/sheet";
import type { AgentSettingsProps } from "@/components/AgentSettings";

type ComposerProps = {
  id: string;
  keepFocus?: boolean;
  onNavigateLeft?: () => boolean;
  compact?: boolean;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  label: string;
  action: string;
  onSend: () => void;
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
  delivery?: DeliveryChoice;
  editor?: { expired?: boolean; onCancel(): void } | null;
  usage?: ReactNode;
  settingsReadOnly?: string;
  voiceScope?: string;
  target?: { repoId: string; taskId?: string; accountId?: string };
  skills?: SkillSelection[];
  onSkillsChange?: (skills: SkillSelection[]) => void;
  /** A built-in command owns the slash token and submission. */
  commandActive?: boolean;
};

export function Composer({
  id, keepFocus, onNavigateLeft, compact, value, onChange, placeholder, label,
  action, onSend, onStop, stopping, stopLabel = "Stop", busy, disabled, sendDisabled,
  attachments, settings, description, defaultModelLabel, delivery, editor, usage,
  settingsReadOnly, target, skills, onSkillsChange, commandActive, voiceScope = id,
}: ComposerProps) {
  const language = usePinkyLanguage();
  const { shortcut } = useSendShortcut();
  const ko = compact && language === "ko";
  const settingsMenu = useSettingsMenu();
  const [configure, setConfigure] = useUpdateState(`composer:${id}:configure`, false);
  const [menuOpen, setMenuOpen] = useState(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const context: SkillContext | undefined = target && (target.taskId ? { taskId: target.taskId } : { ...target, agent: settings.agent });
  const skillContext = settings.agent === "antigravity" || context?.repoId === PINKY_WORKSPACE_ID ? undefined : context;
  const composing = useRef(false);
  const picker = useSkillPicker({ value, onChange, context: skillContext, onSelect: onSkillsChange, textarea, disabled: disabled || busy || commandActive });
  const latest = useRef({ value, onChange }); latest.current = { value, onChange };
  const voice = useVoiceInput(context, settings.agent, target?.repoId, voiceScope, !!(disabled || busy), text => {
    const draft = latest.current.value;
    const next = draft + (draft && !/\s$/.test(draft) ? " " : "") + text;
    latest.current.value = next; latest.current.onChange(next);
  }, () => !composing.current);
  const hasDraft = hasMessageContent(value, attachments.images, skills);
  const compactVoice = voice.active && !hasDraft;
  const locked = disabled || busy;
  const cannotSend = locked || voice.active || !!onStop || sendDisabled || editor?.expired || attachments.preparing || !hasDraft;
  const needsToolbar = !!usage || voice.active || !!voice.error || picker.open || !!editor || configure || settingsMenu.open || menuOpen || attachments.preparing;
  const layout = useComposerLayout(textarea, { hasDraft, forceExpanded: needsToolbar });
  // Disabling the native editor drops focus during a send or a queued first turn.
  // Keep the draft locked without reclaiming focus if the user moves elsewhere.
  const readOnly = keepFocus && layout.focused && locked;
  const voiceLabel = voice.active
    ? (ko ? "음성 입력 중지" : "Stop voice input")
    : (ko ? "음성 입력 시작" : "Start voice input");

  let primary: ReactNode;
  if (editor) {
    primary = <ComposerAction intent="save" aria-label="Save queued message" onClick={onSend} disabled={cannotSend} />;
  } else if (onStop) {
    primary = <ComposerAction intent="stop" aria-label={stopLabel} title={stopping ? (ko ? "중지 중…" : "Stopping…") : stopLabel}
      disabled={stopping} onClick={onStop} />;
  } else if (delivery) {
    primary = <SendControl textarea={textarea} {...delivery} onSend={onSend} disabled={!!busy || voice.active} sendDisabled={cannotSend} />;
  } else {
    primary = <ComposerAction aria-label={action} title={action} onClick={onSend} disabled={cannotSend} busy={busy} />;
  }

  return <Popover open={picker.open} onOpenChange={open => { if (!open) picker.close(); }}><PopoverAnchor asChild><ComposerField
    aria-label={ko ? "메시지 입력창" : "Message composer"} layout={layout} usage={usage} pending={busy || stopping}
    onMouseDownCapture={event => {
      if (keepFocus && event.button === 0 && textarea.current === document.activeElement
        && event.target instanceof Element && event.target.closest('[data-composer-action="send"], [data-composer-action="queue"]')) event.preventDefault();
    }}
    input={{
      shortcut,
      textarea, composing, hidden: compactVoice, id, "aria-label": label, value, placeholder,
      disabled: locked && !readOnly, readOnly, "aria-disabled": readOnly || undefined,
      cannotSend, onSend,
      onChange: e => { onChange(e.target.value); picker.cursor(e.target, true); }, onPaste: locked ? undefined : attachments.onPaste,
      onSelect: e => picker.cursor(e.currentTarget),
      "aria-autocomplete": skillContext ? "list" : undefined, "aria-controls": picker.open && picker.matches.length && !picker.loading ? picker.id : undefined,
      "aria-haspopup": skillContext ? "listbox" : undefined,
      "aria-activedescendant": picker.open && picker.matches.length && !picker.loading ? `${picker.id}-${picker.selected}` : undefined,
      onKeyDown: event => {
        if (event.defaultPrevented) return;
        if (picker.open) return picker.keyDown(event);
        if (!onNavigateLeft || event.key !== "ArrowLeft" || event.repeat
          || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        const { selectionStart, selectionEnd } = event.currentTarget;
        if (selectionStart === 0 && selectionEnd === 0 && onNavigateLeft()) event.preventDefault();
      },
    }}
    leading={<>
      <AttachmentMenu language={compact ? language : undefined} open={menuOpen} onOpenChange={setMenuOpen} disabled={disabled || busy || attachments.preparing}
        preparing={attachments.preparing} onAdd={(files) => void attachments.addFiles(files)}
        voiceActive={voice.active} onCancelVoice={voice.cancel} />
      {!voice.active && skillContext && onSkillsChange && <SkillTrigger aria-label="Choose a skill" title="Skills (/)"
        aria-haspopup="listbox" aria-expanded={picker.open} onClick={picker.trigger} disabled={disabled || busy} />}
    </>}
    actions={<>
      {voice.state === "starting" && <span role="status" className="mr-auto text-xs text-muted-foreground"><Pending>{ko ? "마이크 여는 중…" : "Opening microphone"}</Pending></span>}
      {(voice.state === "recording" || voice.state === "stopping") && <VoiceWaveform levels={voice.meter} />}
      {!compact && !voice.active && <ComposerSettings menu={settingsMenu} settings={settings} expanded={layout.expanded} disabled={disabled || busy}
        configure={configure} setConfigure={setConfigure} settingsReadOnly={settingsReadOnly} description={description}
        defaultModelLabel={defaultModelLabel} textarea={textarea} />}
      <IconButton variant={voice.active ? "secondary" : "ghost"}
        className="shrink-0" aria-label={voiceLabel} title={voiceLabel}
        aria-pressed={voice.active} disabled={disabled || busy || !context || voice.loading || voice.state === "stopping"} onClick={() => { setMenuOpen(false); setConfigure(false); picker.close(); voice.toggle(); }}>
        {voice.state === "stopping" ? <Spinner /> : voice.active ? <Square /> : <Mic />}
      </IconButton>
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
      {primary}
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
    {editor && <InputGroupAddon align="block-start" className="px-3">
      <QueueEditHeader {...editor} busy={busy} />
    </InputGroupAddon>}
    {attachments.images.length > 0 && <InputGroupAddon align="block-start" className="px-3 pt-2 pb-1">
      <AttachmentTray language={compact ? language : undefined} images={attachments.images} disabled={busy} onRemove={attachments.remove} />
    </InputGroupAddon>}
  </ComposerField></PopoverAnchor><SkillMenu picker={picker} textarea={textarea} /></Popover>;
}
