import { PinkyMessageRow, pinkyBubbleStyle } from "@/design-system/product/PinkyMessageRow";
import { createPortal } from "react-dom";
import { useContext, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Archive, Copy, CornerDownRight, Ellipsis, Reply, TextSelect } from "lucide-react";
import { canArchiveTask } from "@/lib/task-order";
import { isClosedTaskStatus, type PinkyReplyTarget, type TaskState } from "@palmagent/shared";
import { mutateTask, useTaskMutations } from "@/task-mutations";
import { ArchiveTaskDialog } from "@/components/ArchiveTaskDialog";
import { PinkyMessageReminderSheet, PinkyReminderMenuItem } from "./PinkyReminder";
import { useLongPress } from "@/shared/ui/interaction/useLongPress";
import { useSwipeToReply } from "@/pages/conversation/model/useSwipeToReply";
import { usePinkyLanguage } from "@/pinky-language";
import { usePinkyResult } from "@/hooks/remote-operations";
import { PinkyChatActions } from "./PinkyChatActions";
import { Button, IconButton } from "@/shared/ui/button";
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/shared/ui/dialog";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/shared/ui/popover";
import { toast } from "@/shared/ui/toaster";
import { controlSize } from "@/shared/ui/tokens/foundations";
import { cn } from "@/shared/lib/utils";

const interactive = "a,button,input,textarea,select,summary,video,[role=button],[contenteditable=true]";
const isMessage = (target: EventTarget, bubble: HTMLElement) =>
  target instanceof Element && bubble.contains(target) && !target.closest(interactive);

const slide = "motion-safe:transition-transform motion-safe:duration-150";
const menuGap = 8;
const menuPadding = 12;

// Measure the stationary slot, never the animated bubble. The transcript's scroll
// padding tracks the floating header and composer, including a wrapped draft.
function messagePlacement(slot: HTMLElement, actions: HTMLElement, naturalHeight?: number) {
  const box = slot.getBoundingClientRect();
  if (naturalHeight !== undefined) box.height = naturalHeight;
  const viewport = slot.closest("[data-transcript-viewport]");
  const bounds = viewport?.getBoundingClientRect();
  const style = viewport && getComputedStyle(viewport);
  const screenTop = window.visualViewport?.offsetTop ?? 0;
  const height = window.visualViewport?.height ?? window.innerHeight;
  const top = Math.max(screenTop, (bounds?.top ?? screenTop) + (parseFloat(style?.scrollPaddingTop ?? "") || 0));
  const bottom = Math.min(screenTop + height, (bounds?.bottom ?? screenTop + height) - (parseFloat(style?.scrollPaddingBottom ?? "") || 0));

  // Keep the existing slide when the bubble and menu can fit on either side.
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
  if (box.height > bottom - top || (y < above && y + box.height > below)) {
    // Reserve the lower edge for the actions. Leave a readable slice even
    // when the keyboard is up and the actions themselves need to scroll.
    const start = top + 8;
    const end = Math.min(bottom, Math.max(below, start + 64));
    const anchor = new DOMRect(box.x, start, box.width, Math.max(1, Math.min(box.height, end - start)));
    return { box, shift: start - box.y, top, bottom, anchor, scroll: true };
  }
  const anchor = new DOMRect(box.x, y, box.width, box.height);
  return { box, shift: y - box.top, top, bottom, anchor, scroll: false };
}

// The incoming bubble paints its own background. A sent message can have
// several surfaces, with transparent space around and between them.
function messageSurfaces(bubble: Element) {
  const parts = bubble.querySelectorAll("[data-message-surface], [data-message-gallery] > *");
  return parts.length ? Array.from(parts) : [bubble];
}

function backdropFrame(slot: HTMLElement, bubble: Element, actions: HTMLElement, pressY?: number) {
  const origin = bubble.getBoundingClientRect();
  const placement = messagePlacement(slot, actions, origin.height);
  const { box, shift, top, bottom, anchor, scroll } = placement;
  // Measure offsets within the bubble so a resize mid-slide never adds its translation twice.
  const parts = messageSurfaces(bubble).map(surface => {
    const rect = surface.getBoundingClientRect();
    // Snap both edges like CSS boxes. A photo can put its caption on a half pixel.
    const left = box.x + rect.x - origin.x;
    const start = box.y + rect.y - origin.y;
    const x = Math.round(left);
    const y = Math.round(start);
    return { x, y: y - top, width: Math.round(left + rect.width) - x, height: Math.round(start + rect.height) - y,
      rx: getComputedStyle(surface).borderTopLeftRadius };
  });
  const height = Math.max(0, bottom - top);
  const offset = scroll ? initialScroll(box, anchor, pressY) : 0;
  const from = {
    "--from-height": Math.min(height, box.height - offset) + "px",
    "--from-slide": `0 ${offset}px`,
  };
  return { ...placement, height, offset, from, translate: shift ? `0 ${shift}px` : "none", parts };
}

// Keep the held line at its screen position where possible, clear of both fades.
function initialScroll(box: DOMRect, anchor: DOMRect, pressY?: number) {
  const inset = Math.min(48, anchor.height / 2);
  const point = pressY ?? anchor.y + anchor.height / 2;
  const visibleY = Math.min(anchor.bottom - inset, Math.max(anchor.y + inset, point));
  return Math.max(0, Math.min(box.height - anchor.height, point - box.y - (visibleY - anchor.y)));
}

// A stationary slot preserves the virtual row. The native viewport and SVG
// highlight share their entrance geometry and move over the same full bubble.
function MessageSlot({ slot, actions, open, pressY, children }: {
  slot: RefObject<HTMLDivElement | null>; actions: RefObject<HTMLDivElement | null>;
  open: boolean; pressY?: number; children: ReactNode;
}) {
  const mask = useId();
  const clip = useId();
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<SVGGElement>(null);
  const [frame, setFrame] = useState<ReturnType<typeof backdropFrame>>();
  useLayoutEffect(() => {
    const row = slot.current;
    const bubble = scroller.current?.firstElementChild;
    if (!open || !row || !bubble) return;
    const viewport = row.closest("[data-transcript-viewport]");
    const position = () => {
      if (actions.current) setFrame(backdropFrame(row, bubble, actions.current, pressY));
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(bubble);
    if (viewport) observer.observe(viewport);
    viewport?.addEventListener("scroll", position);
    window.visualViewport?.addEventListener("resize", position);
    window.visualViewport?.addEventListener("scroll", position);
    return () => {
      observer.disconnect();
      viewport?.removeEventListener("scroll", position);
      window.visualViewport?.removeEventListener("resize", position);
      window.visualViewport?.removeEventListener("scroll", position);
      setFrame(undefined);
    };
  }, [open, slot, actions, pressY]);

  const reading = open && frame?.scroll ? frame : undefined;
  const anchor = reading?.anchor;
  const radius = reading?.parts.at(-1)?.rx;
  // Initialize once. A keyboard resize must not undo a manual scroll.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || !reading) return;
    el.scrollTop = reading.offset;
    // Let the browser pan, without changing the transcript's follow state.
    const contain = (event: Event) => event.stopPropagation();
    const events = ["touchstart", "touchmove", "wheel"];
    for (const type of events) el.addEventListener(type, contain, { passive: true });
    return () => {
      for (const type of events) el.removeEventListener(type, contain);
    };
  }, [!!reading]);
  useLayoutEffect(() => {
    const el = scroller.current;
    const surfaces = content.current;
    if (!el || !anchor || !surfaces) return;
    const update = () => {
      const { scrollTop, scrollHeight } = el;
      surfaces.setAttribute("transform", `translate(0 ${-scrollTop})`);
      el.toggleAttribute("data-more-above", scrollTop > 0);
      el.toggleAttribute("data-more-below", scrollHeight - anchor.height - scrollTop > 1);
    };
    update();
    el.addEventListener("scroll", update);
    return () => {
      el.removeEventListener("scroll", update);
      el.removeAttribute("data-more-above");
      el.removeAttribute("data-more-below");
      surfaces.removeAttribute("transform");
    };
  }, [anchor]);

  const translate = frame?.translate;
  return <div ref={slot} className="min-w-0" data-pinky-selected={open || undefined}
    style={reading ? { height: reading.box.height } : { "--message-slide": translate } as React.CSSProperties}>
    <div ref={scroller} data-pinky-scroll={reading && (reading.parts.length > 1 ? "group" : "bubble")}
      tabIndex={reading ? 0 : undefined}
      style={reading && { ...reading.from, translate, height: reading.anchor.height, borderRadius: radius }}>
      {children}
    </div>
    {open && createPortal(<svg aria-hidden className={cn("fixed inset-0 z-(--pds-layer-scrim) size-full touch-none", reading && "pointer-events-none")}>
      <mask id={mask}>
        <rect width="100%" height="100%" fill="white" />
        <svg y={frame?.top} width="100%" height={frame?.height}>
          {reading && <clipPath id={clip}>
            <rect className="pinky-scroll-size" x={reading.box.x} y={reading.box.y - reading.top} rx={radius}
              width={reading.box.width} style={{ ...reading.from, height: reading.anchor.height }} />
          </clipPath>}
          <g className={reading ? "pinky-scroll-slide" : slide} fill="black" style={{ ...reading?.from, translate }}
            clipPath={reading ? `url(#${clip})` : undefined}>
            <g ref={content}>
              {frame?.parts.map((rect, i) => <rect key={i} {...rect} />)}
            </g>
          </g>
        </svg>
      </mask>
      <rect width="100%" height="100%" fill="black" opacity=".45" mask={`url(#${mask})`} />
      {/* SVG masks affect paint only. Pass touches through to the native scroller. */}
      {anchor && <path className="pointer-events-auto" fill="transparent" fillRule="evenodd"
        d={`M0 0H${window.innerWidth}V${window.innerHeight}H0Z M${anchor.x} ${anchor.y}h${anchor.width}v${anchor.height}H${anchor.x}Z`} />}
    </svg>, document.body)}
  </div>;
}

function archiveCandidate(messageId?: string, projects?: TaskState[]) {
  const id = messageId && /^pinky-note:(?:merged|insight:[^:]+):(.+)$/.exec(messageId)?.[1];
  const task = id ? projects?.find(project => project.taskId === id) : undefined;
  return task && !task.origin && task.status === "idle" && !task.pinnedAt && task.prs?.length &&
    task.prs.every(pr => pr.status === "merged") ? task : undefined;
}

function PinkyArchiveDialog({ task, subject, trigger, close }: {
  task: TaskState; subject: string; trigger: RefObject<HTMLButtonElement | null>; close(): void;
}) {
  const pending = useTaskMutations().get(task.taskId)?.pending;
  return <ArchiveTaskDialog subject={subject} triggerRef={trigger} disabled={!!pending || !canArchiveTask(task)} onClose={close}
    onArchive={() => { close(); void mutateTask(task.taskId, { hidden: true }); }} />;
}

type MessagePanel = "select" | "reminder" | "archive";

function PinkyBubble({ target, messageId, text, self, children }: {
  target: PinkyReplyTarget; messageId?: string; text?: string; self?: boolean; children: ReactNode;
}) {
  const chat = useContext(PinkyChatActions);
  const ko = usePinkyLanguage() === "ko";
  const [menu, setMenu] = useState<"hold" | "trigger" | null>(null);
  const open = !!menu && !!chat?.reply;
  const [panel, setPanel] = useState<MessagePanel | null>(null);
  const archive = open || panel === "archive" ? archiveCandidate(messageId, chat?.projects) : undefined;
  const thread = chat?.thread && !isClosedTaskStatus(chat.thread.status) ? chat.thread : undefined;
  const slot = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const transferFocus = useRef(false);
  const label = ko ? "메시지 메뉴" : "Message actions";
  const pressY = useRef<number>(undefined);
  const suppressRelease = useRef(false);
  const press = useLongPress(() => { suppressRelease.current = true; setMenu("hold"); }, undefined, !chat?.reply);
  const swipe = useSwipeToReply(target.key, chat?.reply && !open && !panel ? () => chat.reply?.(target) : undefined);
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
  useLayoutEffect(() => {
    if ((panel === "archive" && !archive) || (panel === "reminder" && !thread)) setPanel(null);
  }, [panel, !!archive, !!thread]);
  function show(panel: MessagePanel) {
    transferFocus.current = true;
    setMenu(null);
    setPanel(panel);
  }
  const close = () => setPanel(null);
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
    <MessageSlot slot={slot} actions={actions} open={open} pressY={menu === "hold" ? pressY.current : undefined}>
      <div style={feedback ? { transform: `translateX(${feedback.offset}px)` } : undefined}
        className={cn(pinkyBubbleStyle(self), "relative", chat?.reply && "[touch-action:pan-y_pinch-zoom]",
          !feedback && slide,
          chat?.reply && text && "[@media(pointer:coarse)]:select-none [@media(pointer:coarse)]:[-webkit-touch-callout:none]",
          open && "z-10 [translate:var(--message-slide)]")}
        onPointerDown={event => {
          if (!chat?.reply || !isMessage(event.target, event.currentTarget)) return;
          pressY.current = event.clientY;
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
    </MessageSlot>
    {chat?.reply && <PopoverTrigger asChild>
      <IconButton ref={trigger} aria-label={`${label}: ${target.text.slice(0, 80)}`} title={label}
        className="pointer-events-none text-muted-foreground opacity-0 group-hover/reply:pointer-events-auto group-hover/reply:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100">
        <Ellipsis />
      </IconButton>
    </PopoverTrigger>}
    {open && <PopoverContent ref={actions} align={self ? "end" : "start"} sideOffset={menuGap} collisionPadding={menuPadding} aria-label={label} className="max-h-[var(--radix-popover-content-available-height)] w-48 gap-0 overflow-y-auto rounded-3xl border p-1.5 shadow-xl"
      // A phone can retarget the hold's release click to an action under the finger.
      onPointerDownCapture={() => { suppressRelease.current = false; }}
      onClickCapture={event => {
        if (menu === "hold" && suppressRelease.current && event.detail) { event.preventDefault(); event.stopPropagation(); }
      }}
      onInteractOutside={event => {
        if (event.target instanceof Element && slot.current?.contains(event.target) && event.target.closest("[data-pinky-scroll]")) event.preventDefault();
      }}
      onOpenAutoFocus={event => { transferFocus.current = false; if (menu === "hold") press.onOpenAutoFocus(event); }}
      onCloseAutoFocus={event => { if (transferFocus.current || menu === "hold") event.preventDefault(); }}>
      <Button variant="ghost" size="navigation" onClick={() => {
        transferFocus.current = true;
        setMenu(null);
        chat?.reply?.(target);
      }}><Reply />{ko ? "답장" : "Reply"}</Button>
      {thread && <PinkyReminderMenuItem onClick={() => show("reminder")} />}
      {archive && chat?.archiveSubject && <Button variant="ghost" size="navigation" disabled={!canArchiveTask(archive)} onClick={() => show("archive")}>
        <Archive />{ko ? "작업 보관…" : "Archive task…"}
      </Button>}
      {text && <>
        <Button variant="ghost" size="navigation" onClick={copy}><Copy />{ko ? "복사" : "Copy"}</Button>
        <Button variant="ghost" size="navigation" onClick={() => show("select")}><TextSelect />{ko ? "텍스트 선택" : "Select text"}</Button>
      </>}
    </PopoverContent>}
    {panel === "reminder" && thread && <PinkyMessageReminderSheet task={thread} target={target} trigger={trigger} close={close} />}
    {panel === "archive" && archive && chat?.archiveSubject &&
      <PinkyArchiveDialog task={archive} subject={chat.archiveSubject(archive)} trigger={trigger} close={close} />}
    {panel === "select" && <Dialog open onOpenChange={open => { if (!open) close(); }}>
      <DialogContent aria-describedby={undefined} returnFocus={trigger}>
        <DialogHeader><DialogTitle>{ko ? "텍스트 선택" : "Select text"}</DialogTitle></DialogHeader>
        <DialogBody><p className="whitespace-pre-wrap [overflow-wrap:anywhere] select-text">{text}</p></DialogBody>
      </DialogContent>
    </Dialog>}
  </Popover>;
}

export function PinkyReport({ room, job, text }: { room: string; job: string; text?: string }) {
  const ko = usePinkyLanguage() === "ko";
  const [open, setOpen] = useState(false);
  const query = usePinkyResult(room, job, open);
  const report = query.data?.report ?? text;
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild>
      <Button variant="ghost" size="sm" className="mt-1 self-start text-muted-foreground">
        {ko ? "원본 보고 보기" : "View original report"}
      </Button>
    </DialogTrigger>
    <DialogContent aria-describedby={undefined}>
      <DialogHeader><DialogTitle>{ko ? "원본 보고" : "Original report"}</DialogTitle></DialogHeader>
      <DialogBody>
        <p className="whitespace-pre-wrap [overflow-wrap:anywhere] select-text">{report ??
          (query.isFetching ? (ko ? "불러오는 중…" : "Loading…") : (ko ? "보고서를 불러오지 못했어요." : "Report unavailable."))}</p>
        {query.isError && <Button variant="ghost" onClick={() => void query.refetch()}>{ko ? "다시 시도" : "Retry"}</Button>}
      </DialogBody>
    </DialogContent>
  </Dialog>;
}

export function PinkyMessage({ self, pending, target, messageId, text, parent, children }: {
  self?: boolean; pending?: boolean; target?: PinkyReplyTarget; messageId?: string; text?: string; parent?: PinkyReplyTarget; children: ReactNode;
}) {
  const chat = useContext(PinkyChatActions);
  const ko = usePinkyLanguage() === "ko";
  if (!chat) return children;
  const branch = target && chat.conversation?.branches.get(target.key);
  const count = branch && branch.root.key === target?.key ? branch.rows.length - 1 : 0;
  return <PinkyMessageRow self={self}
    quote={parent && !chat.insideReplies && (!branch || branch.root.key !== target?.key) && <button type="button" className="flex max-w-[84%] items-center gap-1 truncate px-2 pb-1 text-xs text-muted-foreground"
      disabled={!chat.openReplies} aria-label={`${ko ? "인용한 메시지 열기" : "Open quoted message"}: ${parent.text.slice(0, 80)}`} onClick={event => chat.openReplies?.(parent, event.currentTarget)}>
      <Reply className="size-3 shrink-0" /><span className="truncate">{parent.text.split("\n", 1)[0]}</span>
    </button>}
    replies={count > 0 && target && <button type="button" className="rounded px-3 py-1 text-xs text-muted-foreground hover:underline"
      disabled={!chat.openReplies} onClick={event => chat.openReplies?.(target, event.currentTarget)}>{ko ? `답장 ${count}개` : `${count} ${count === 1 ? "reply" : "replies"}`}</button>}>
    {target ? <PinkyBubble target={target} messageId={messageId} text={text} self={self}>{children}</PinkyBubble> :
      <div className={pinkyBubbleStyle(self)}>{children}</div>}
    {/* Keep the same line breaks and row height before the menu is available. */}
    {!chat.insideReplies && (pending || (target && !chat.reply)) &&
      <span aria-hidden className={cn(controlSize.touch, "shrink-0")} />}
  </PinkyMessageRow>;
}
