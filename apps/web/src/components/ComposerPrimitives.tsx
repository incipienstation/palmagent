import { useEffect, useLayoutEffect, useRef, type ComponentProps, type RefObject } from "react";
import { ArrowUp, ListPlus, Loader2, Square } from "lucide-react";
import { floatingField } from "@/design-system/controls";
import { useSendShortcut } from "../SendShortcutProvider";
import { useFadingPlaceholder } from "../hooks/useFadingPlaceholder";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";
import { InputGroup, InputGroupTextarea } from "./ui/input-group";
import { ComposerScrollbar } from "./ComposerScrollbar";

export function ComposerSurface({ className, pending, ...props }: ComponentProps<typeof InputGroup> & { pending?: boolean }) {
  return <InputGroup className={cn(floatingField, "composer overflow-clip p-1", pending && "composer-pending", className)} {...props} />;
}

/** Shared native input behavior for task and side-chat composers. */
export function ComposerInput({ textarea, composing: externalComposing, expanded, hidden: compactVoice = false,
  value, placeholder = "", cannotSend, onSend, submitOnEnter, onKeyDown, ...props }: Omit<ComponentProps<"textarea">, "value" | "ref"> & {
  textarea: RefObject<HTMLTextAreaElement | null>;
  composing?: RefObject<boolean>;
  expanded: boolean;
  value: string;
  cannotSend?: boolean;
  onSend?: () => void;
  submitOnEnter?: boolean;
}) {
  const localComposing = useRef(false);
  const composing = externalComposing ?? localComposing;
  const { shortcut } = useSendShortcut();
  const hint = useFadingPlaceholder(placeholder, value.length === 0 && !compactVoice);
  // Chromium can copy a textarea's placeholder or draft when a document
  // selection spans the field, even with user-select: none.
  useEffect(() => {
    const editor = textarea.current;
    if (!editor || compactVoice) return;
    const entry = editor.parentElement!;
    const doc = editor.ownerDocument;
    const limitSelection = () => {
      const selection = doc.getSelection();
      if (!selection?.rangeCount || selection.isCollapsed || entry.contains(selection.anchorNode)) return;
      const range = selection.getRangeAt(0);
      if (!range.intersectsNode(editor) || !editor.getClientRects().length) return;
      const forward = selection.anchorNode === range.startContainer && selection.anchorOffset === range.startOffset;
      selection.extend(entry, forward ? 0 : entry.childNodes.length);
    };
    doc.addEventListener("selectionchange", limitSelection);
    doc.addEventListener("copy", limitSelection);
    return () => {
      doc.removeEventListener("selectionchange", limitSelection);
      doc.removeEventListener("copy", limitSelection);
    };
  }, [textarea, compactVoice]);

  useLayoutEffect(() => {
    const el = textarea.current;
    if (!el || compactVoice) return;
    if (!expanded) {
      // The collapsed textarea already has a fixed CSS height.
      el.style.height = "";
      return;
    }
    const resize = () => {
      // An empty, minimum-height input can keep its size if the placeholder fits.
      if (!value && el.style.height === "56px" && el.scrollHeight <= 56) return;
      // Measure without animating through zero. Resume from the current visual
      // height so a focus reversal during the transition remains continuous.
      const current = el.getBoundingClientRect().height;
      const { paddingLeft, paddingRight } = getComputedStyle(el);
      el.style.transition = "none";
      el.style.height = "0px";
      el.style.paddingLeft = el.style.paddingRight = "12px";
      const target = Math.max(56, Math.min(el.scrollHeight, 144));
      el.style.height = `${current}px`;
      el.style.paddingLeft = paddingLeft;
      el.style.paddingRight = paddingRight;
      void el.offsetHeight;
      el.style.transition = "";
      el.style.paddingLeft = el.style.paddingRight = "";
      el.style.height = `${target}px`;
    };
    resize();
    let width = el.clientWidth;
    const observer = new ResizeObserver(() => {
      // Width changes can wrap text without a value change (rotation/split view).
      if (width !== el.clientWidth) { width = el.clientWidth; resize(); }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [value, expanded, compactVoice]);

  return <div className="composer-entry relative order-1 basis-full" hidden={compactVoice}>
    <InputGroupTextarea data-blur-on-dismiss {...props} ref={textarea} value={value} rows={1}
      aria-keyshortcuts={shortcut === "enter" ? "Enter Meta+Enter Control+Enter" : "Meta+Enter Control+Enter"}
      onCompositionStart={() => { composing.current = true; }}
      onCompositionEnd={() => { composing.current = false; }}
      onBlur={() => { composing.current = false; }}
      onKeyDown={event => {
        // IME confirmation can arrive after compositionend with keyCode 229.
        if (composing.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
        onKeyDown?.(event);
        if (event.defaultPrevented || event.key !== "Enter" || event.shiftKey || event.altKey) return;
        if (shortcut !== "enter" && !event.metaKey && !event.ctrlKey) return;
        event.preventDefault();
        if (event.repeat || cannotSend) return;
        if (onSend) onSend();
        else if (submitOnEnter) event.currentTarget.form?.requestSubmit();
      }}
      hidden={compactVoice} placeholder={hint.text} data-placeholder-fading={hint.fading}
      className="composer-input block w-full px-3 py-2.5"
    />
    {value && !compactVoice ? <ComposerScrollbar textarea={textarea} value={value} /> : null}
  </div>;
}

export function ComposerAction({ stop, busy, queue, className, ...props }: Omit<ComponentProps<typeof Button>, "children"> & { stop?: boolean; busy?: boolean; queue?: boolean }) {
  const SendIcon = queue ? ListPlus : ArrowUp;
  return <Button type="button" variant="ghost" size="icon-lg" className={cn("group shrink-0 active:bg-transparent", className)} {...props}>
    <span data-stop-visual={stop || undefined} data-send-visual={!stop || undefined} aria-hidden="true"
      className="pointer-events-none flex size-10 items-center justify-center rounded-full border border-action-pressed bg-primary text-primary-foreground group-active:bg-action-pressed">
      {stop ? <Square className="size-(--pds-icon-row)" fill="currentColor" /> : busy ? <Loader2 className="size-(--pds-icon-row) motion-safe:animate-spin" /> : <SendIcon className="size-(--pds-icon-row)" />}
    </span>
  </Button>;
}
