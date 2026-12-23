import { createPortal } from "react-dom";
import { useContext, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Copy, CornerDownRight, Ellipsis, Reply, TextSelect } from "lucide-react";
import type { PinkyReplyTarget } from "@palmagent/shared";
import { useLongPress } from "../hooks/useLongPress";
import { useSwipeToReply } from "../hooks/useSwipeToReply";
import { usePinkyLanguage } from "../pinky-language";
import { PinkyChatActions } from "./PinkyChatActions";
import { Button, IconButton } from "./ui/button";
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from "./ui/dialog";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "./ui/popover";
import { toast } from "./ui/toaster";
import { controlSize } from "@/design-system/tokens/foundations";
import { cn } from "../lib/utils";

const interactive = "a,button,input,textarea,select,summary,video,[role=button],[contenteditable=true]";
const isMessage = (target: EventTarget, bubble: HTMLElement) =>
  target instanceof Element && bubble.contains(target) && !target.closest(interactive);
const bubbleStyle = "min-w-0 rounded-3xl [&_[data-slot=message]]:mb-0 [&_[data-slot=bubble]]:max-w-full";

const slide = "motion-safe:transition-transform motion-safe:duration-150";
const menuGap = 8;
const menuPadding = 12;

// Measure the stationary slot, never the animated bubble. The transcript's scroll
// padding tracks the floating header and composer, including a wrapped draft.
function messagePlacement(slot: HTMLElement, actions: HTMLElement) {
  const box = slot.getBoundingClientRect();
  const viewport = slot.closest("[data-transcript-viewport]");
  const bounds = viewport?.getBoundingClientRect();
  const style = viewport && getComputedStyle(viewport);
  const screenTop = window.visualViewport?.offsetTop ?? 0;
  const height = window.visualViewport?.height ?? window.innerHeight;
  const top = (bounds?.top ?? screenTop) + (parseFloat(style?.scrollPaddingTop ?? "") || 0);
  const bottom = (bounds?.bottom ?? screenTop + height) - (parseFloat(style?.scrollPaddingBottom ?? "") || 0);

  // Stop at the nearer edge for long answers. Keep the current passage when both ends are clipped.
  let y = box.top;
  if (box.top < top && box.bottom < bottom) y = Math.min(top + 8, bottom - box.height);
  if (box.bottom > bottom && box.top > top) y = Math.max(bottom - box.height, top);

  // The portalled menu can use the space over the docks. Only make extra room
  // if neither side fits, preferring the shorter trip when either move works.
  const menuHeight = actions.scrollHeight + actions.offsetHeight - actions.clientHeight;
  const space = menuHeight + menuGap + menuPadding;
  const above = screenTop + space;
  const below = screenTop + height - space;
  if (y < above && y + box.height > below) {
    const up = below - box.height;
    if (up >= top && (above + box.height > bottom || y - up <= above - y)) y = up;
    else if (above + box.height <= bottom) y = above;
  }
  // Only cap the fallback anchor. A short viewport can still fit the full menu on one side.
  const inset = Math.min(space, height / 2);
  const anchor = y < above && y + box.height > below
    ? new DOMRect(box.x, screenTop + inset, box.width, height - 2 * inset)
    : new DOMRect(box.x, y, box.width, box.height);
  return { box, shift: y - box.top, top, bottom, anchor };
}

function MessageBackdrop({ slot, actions }: { slot: HTMLElement; actions: RefObject<HTMLDivElement | null> }) {
  const cutout = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const viewport = slot.closest("[data-transcript-viewport]");
    const position = () => {
      if (!actions.current || !cutout.current) return;
      const { box, shift, top, bottom } = messagePlacement(slot, actions.current);
      const start = Math.max(box.top, top - shift);
      const end = Math.min(box.bottom, bottom - shift);
      const translate = shift ? `0 ${shift}px` : "none";
      slot.style.setProperty("--message-slide", translate);
      Object.assign(cutout.current.style, {
        top: start + "px", left: box.left + "px", width: box.width + "px", height: Math.max(0, end - start) + "px",
        translate,
      });
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(slot);
    if (viewport) observer.observe(viewport);
    window.addEventListener("scroll", position, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", position, true);
      slot.style.removeProperty("--message-slide");
    };
  }, [slot, actions]);
  return createPortal(<div aria-hidden className="fixed inset-0 z-(--pds-layer-scrim) touch-none overflow-hidden">
    <div ref={cutout} className={cn("absolute rounded-3xl shadow-[0_0_0_150vmax_rgb(0_0_0/45%)]", slide)} />
  </div>, document.body);
}

function PinkyBubble({ target, text, self, children }: {
  target: PinkyReplyTarget; text?: string; self?: boolean; children: ReactNode;
}) {
  const chat = useContext(PinkyChatActions);
  const ko = usePinkyLanguage() === "ko";
  const [menu, setMenu] = useState<"hold" | "trigger" | null>(null);
  const open = !!menu && !!chat?.reply;
  const [selecting, setSelecting] = useState(false);
  const slot = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const transferFocus = useRef(false);
  const label = ko ? "메시지 메뉴" : "Message actions";
  const press = useLongPress(() => setMenu("hold"), undefined, !chat?.reply);
  const swipe = useSwipeToReply(target.key, chat?.reply && !open && !selecting ? () => chat.reply?.(target) : undefined);
  const { feedback } = swipe;
  // Anchor to the destination so the menu never flips sides mid-slide.
  const actions = useRef<HTMLDivElement>(null);
  const anchor = useRef({
    get contextElement() { return slot.current ?? undefined; },
    getBoundingClientRect() {
      return slot.current && actions.current ? messagePlacement(slot.current, actions.current).anchor : new DOMRect();
    },
  });
  useLayoutEffect(() => { if (!chat?.reply) setMenu(null); }, [!!chat?.reply]);
  async function copy() {
    setMenu(null);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      toast({ title: ko ? "복사했어요" : "Copied", variant: "success" });
    } catch {
      toast({ title: ko ? "복사하지 못했어요. 텍스트를 선택해 주세요." : "Couldn’t copy. Select the text to copy it.", variant: "destructive" });
    }
  }
  return <Popover open={open} onOpenChange={value => setMenu(value ? "trigger" : null)}>
    <PopoverAnchor virtualRef={anchor} />
    <div ref={slot} className="min-w-0" data-pinky-selected={open || undefined}>
      <div style={feedback ? { transform: `translateX(${feedback.offset}px)` } : undefined}
        className={cn(bubbleStyle, "relative", chat?.reply && "[touch-action:pan-y_pinch-zoom]",
          !feedback && slide, !self && "bg-muted px-4 py-2.5",
          chat?.reply && text && "[@media(pointer:coarse)]:select-none [@media(pointer:coarse)]:[-webkit-touch-callout:none]",
          open && "z-10 ring-2 ring-primary/40 [translate:var(--message-slide)]", open && self && "bg-background")}
        onPointerDown={event => {
          if (!chat?.reply || !isMessage(event.target, event.currentTarget)) return;
          press.handlers.onPointerDown(event);
          swipe.down(event);
        }}
        onPointerMove={event => { press.handlers.onPointerMove(event); swipe.move(event); }}
        onPointerUp={event => { press.handlers.onPointerUp(); swipe.up(event); }}
        onPointerCancel={() => { press.handlers.onPointerCancel(); swipe.cancel(); }}
        onPointerLeave={press.handlers.onPointerLeave}
        onLostPointerCapture={swipe.cancel}
        onContextMenu={event => {
          if (!chat?.reply || !isMessage(event.target, event.currentTarget) || window.getSelection()?.toString()) return;
          const touch = event.nativeEvent instanceof PointerEvent && event.nativeEvent.pointerType === "touch";
          if (event.button === 2 && !touch) { event.preventDefault(); setMenu("trigger"); }
          else press.handlers.onContextMenu(event);
        }}>
        {feedback && <CornerDownRight aria-hidden
          className={cn("pointer-events-none absolute -left-7 size-5 -translate-y-1/2",
            feedback.ready ? "text-primary" : "scale-90 text-muted-foreground")}
          style={{ top: feedback.arrowY, opacity: Math.min(1, feedback.offset / 32) }} />}
        {children}
      </div>
    </div>
    {open && slot.current && <MessageBackdrop slot={slot.current} actions={actions} />}
    {chat?.reply && <PopoverTrigger asChild>
      <IconButton ref={trigger} aria-label={`${label}: ${target.text.slice(0, 80)}`} title={label}
        className="pointer-events-none text-muted-foreground opacity-0 group-hover/reply:pointer-events-auto group-hover/reply:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100">
        <Ellipsis />
      </IconButton>
    </PopoverTrigger>}
    {open && <PopoverContent ref={actions} align={self ? "end" : "start"} sideOffset={menuGap} collisionPadding={menuPadding} aria-label={label} className="max-h-[var(--radix-popover-content-available-height)] w-48 gap-0 overflow-y-auto rounded-3xl border p-1.5 shadow-xl"
      onOpenAutoFocus={event => { transferFocus.current = false; if (menu === "hold") press.onOpenAutoFocus(event); }}
      onCloseAutoFocus={event => { if (transferFocus.current || menu === "hold") event.preventDefault(); }}>
      <Button variant="ghost" size="navigation" onClick={() => {
        transferFocus.current = true;
        setMenu(null);
        chat?.reply?.(target);
      }}><Reply />{ko ? "답장" : "Reply"}</Button>
      {text && <>
        <Button variant="ghost" size="navigation" onClick={copy}><Copy />{ko ? "복사" : "Copy"}</Button>
        <Button variant="ghost" size="navigation" onClick={() => {
          transferFocus.current = true;
          setMenu(null);
          setSelecting(true);
        }}><TextSelect />{ko ? "텍스트 선택" : "Select text"}</Button>
      </>}
    </PopoverContent>}
    {selecting && <Dialog open onOpenChange={setSelecting}>
      <DialogContent aria-describedby={undefined} returnFocus={trigger}>
        <DialogHeader><DialogTitle>{ko ? "텍스트 선택" : "Select text"}</DialogTitle></DialogHeader>
        <DialogBody><p className="whitespace-pre-wrap [overflow-wrap:anywhere] select-text">{text}</p></DialogBody>
      </DialogContent>
    </Dialog>}
  </Popover>;
}

export function PinkyMessage({ self, pending, target, text, parent, children }: {
  self?: boolean; pending?: boolean; target?: PinkyReplyTarget; text?: string; parent?: PinkyReplyTarget; children: ReactNode;
}) {
  const chat = useContext(PinkyChatActions);
  const ko = usePinkyLanguage() === "ko";
  if (!chat) return children;
  const branch = target && chat.conversation?.branches.get(target.key);
  const count = branch && branch.root.key === target?.key ? branch.rows.length - 1 : 0;
  return <div className={cn("mb-2 flex min-w-0 flex-col items-start", self && "items-end")}>
    {parent && !chat.insideReplies && (!branch || branch.root.key !== target?.key) && <button type="button" className="flex max-w-[84%] items-center gap-1 truncate px-2 pb-1 text-xs text-muted-foreground"
      disabled={!chat.openReplies} aria-label={`${ko ? "인용한 메시지 열기" : "Open quoted message"}: ${parent.text.slice(0, 80)}`} onClick={event => chat.openReplies?.(parent, event.currentTarget)}>
      <Reply className="size-3 shrink-0" /><span className="truncate">{parent.text.split("\n", 1)[0]}</span>
    </button>}
    <div className={cn("group/reply flex max-w-[96%] min-w-0 items-end gap-1 @min-[30rem]/conversation:max-w-[89%]", self && "flex-row-reverse")}>
      {target ? <PinkyBubble target={target} text={text} self={self}>{children}</PinkyBubble> :
        <div className={cn(bubbleStyle, !self && "bg-muted px-4 py-2.5")}>{children}</div>}
      {/* Keep the same line breaks and row height before the menu is available. */}
      {!chat.insideReplies && (pending || (target && !chat.reply)) &&
        <span aria-hidden className={cn(controlSize.touch, "shrink-0")} />}
    </div>
    {count > 0 && target && <button type="button" className="rounded px-3 py-1 text-xs text-muted-foreground hover:underline"
      disabled={!chat.openReplies} onClick={event => chat.openReplies?.(target, event.currentTarget)}>{ko ? `답장 ${count}개` : `${count} ${count === 1 ? "reply" : "replies"}`}</button>}
  </div>;
}
