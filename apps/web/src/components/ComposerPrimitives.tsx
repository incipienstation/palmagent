import { useEffect, useLayoutEffect, useRef, type ComponentProps, type RefObject } from "react";
import { ArrowUp, Check, ListPlus, Square } from "lucide-react";
import { iconSize } from "@/shared/ui/tokens/foundations";
import type { SendShortcut } from "../SendShortcutProvider";
import { useFadingPlaceholder } from "@/shared/ui/interaction/useFadingPlaceholder";
import { cn } from "@/shared/lib/utils";
import { IconButton } from "@/shared/ui/button";
import { InputGroupTextarea } from "@/shared/ui/input-group";
import { Spinner } from "@/shared/ui/spinner";
import { ComposerScrollbar } from "./ComposerScrollbar";

/** Shared native input behavior for task and side-chat composers. */
export function ComposerInput({ textarea, composing: externalComposing, expanded, hidden: compactVoice = false,
  value, placeholder = "", shortcut = "modifier-enter", cannotSend, onSend, onKeyDown, ...props }: Omit<ComponentProps<"textarea">, "value" | "ref"> & {
  textarea: RefObject<HTMLTextAreaElement | null>;
  composing?: RefObject<boolean>;
  expanded: boolean;
  value: string;
  shortcut?: SendShortcut;
  cannotSend?: boolean;
  onSend: () => void;
}) {
  const localComposing = useRef(false);
  const composing = externalComposing ?? localComposing;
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
    const entry = el.parentElement!;
    if (!expanded) {
      entry.removeAttribute("data-wrapped");
      // Return to the native single row.
      el.style.height = "";
      return;
    }
    const resize = () => {
      // The field owns the line height and viewport cap. Measure at the
      // actual editor width, including when actions sit beside the text.
      const current = el.getBoundingClientRect().height;
      el.style.transition = "none";
      el.style.height = "0px";
      if (entry.closest(".composer[data-inline]")) {
        // Test the narrow row first, even when the last draft used the full
        // width. Otherwise text that fits only at full width can oscillate.
        entry.removeAttribute("data-wrapped");
        if (value && el.scrollHeight > el.clientHeight + 1) entry.setAttribute("data-wrapped", "");
      }
      // Keep the natural row count. A pixel height measured under the keyboard
      // would keep clipping a row when the viewport cap and padding change.
      const { lineHeight, paddingTop } = getComputedStyle(el);
      const rows = Math.round((el.scrollHeight - 2 * parseFloat(paddingTop)) / parseFloat(lineHeight));
      el.style.height = `${current}px`;
      void el.offsetHeight;
      el.style.transition = "";
      el.style.height = `calc(${rows}lh + 2 * var(--draft-edge))`;
    };
    resize();
    let width = el.clientWidth;
    let previousMax = 0;
    // A font swap can shorten the draft without resizing the field. Remember
    // the new end when the browser clamps the scroll position.
    const rememberEnd = () => {
      const max = el.scrollHeight - el.clientHeight;
      if (el.scrollTop >= max - 1) previousMax = max;
    };
    const observer = new ResizeObserver(() => {
      // Width changes can wrap text without a value change (rotation/split view).
      if (width !== el.clientWidth) { width = el.clientWidth; resize(); }
      // The first notification follows an edit. On later resizes, follow the
      // end only if the user was still there before the keyboard or layout changed.
      const max = el.scrollHeight - el.clientHeight;
      if (max > previousMax && el.scrollTop >= previousMax - 1 &&
          el === el.ownerDocument.activeElement && el.selectionStart === el.value.length) {
        el.scrollTop = max;
      }
      previousMax = max;
    });
    el.addEventListener("scroll", rememberEnd);
    observer.observe(el);
    return () => {
      el.removeEventListener("scroll", rememberEnd);
      observer.disconnect();
    };
  }, [value, expanded, compactVoice]);

  return <div className="composer-entry relative order-1 min-w-0 basis-full" hidden={compactVoice}>
    <InputGroupTextarea data-blur-on-dismiss {...props} ref={textarea} value={value} rows={1}
      aria-keyshortcuts={shortcut === "enter" ? "Enter Meta+Enter Control+Enter" : "Meta+Enter Control+Enter"}
      onCompositionStart={() => { composing.current = true; }}
      onCompositionEnd={() => { composing.current = false; }}
      onBlur={() => { composing.current = false; }}
      onKeyDown={event => {
        // IME confirmation can arrive after compositionend with keyCode 229.
        if (composing.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) {
          // Escape dismisses the IME candidate before it can close a surrounding panel.
          if (event.key === "Escape") event.stopPropagation();
          return;
        }
        onKeyDown?.(event);
        if (event.defaultPrevented || event.key !== "Enter" || event.shiftKey || event.altKey) return;
        if (shortcut !== "enter" && !event.metaKey && !event.ctrlKey) return;
        event.preventDefault();
        if (event.repeat || cannotSend) return;
        onSend();
      }}
      hidden={compactVoice} placeholder={hint.text} data-placeholder-fading={hint.fading}
      className="composer-input block w-full px-3"
    />
    {value && !compactVoice ? <ComposerScrollbar textarea={textarea} value={value} /> : null}
  </div>;
}

export function SkillTrigger(props: ComponentProps<typeof IconButton>) {
  return <IconButton className="composer-skill" {...props}>
    <Square aria-hidden><line x1="10" y1="17" x2="14" y2="7" /></Square>
  </IconButton>;
}

const actionIcons = { send: ArrowUp, queue: ListPlus, save: Check, stop: Square };

export function ComposerAction({ intent = "send", busy, className, ...props }: Omit<ComponentProps<typeof IconButton>, "children"> & {
  intent?: keyof typeof actionIcons; busy?: boolean;
}) {
  const Icon = actionIcons[intent];
  // Stop must not inherit focus from the button that just submitted a message.
  return <IconButton key={intent === "stop" ? "stop" : "submit"} data-composer-action={intent}
    className={cn("group shrink-0 active:bg-transparent", className)} {...props}>
    <span aria-hidden="true" className="composer-action-visual pointer-events-none flex size-10 items-center justify-center rounded-full border border-action-pressed bg-primary text-primary-foreground group-active:bg-action-pressed">
      {busy ? <Spinner className={iconSize.row} /> : <Icon className={cn(iconSize.row, intent === "stop" && "fill-current")} />}
    </span>
  </IconButton>;
}
