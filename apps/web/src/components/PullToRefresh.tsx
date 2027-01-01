import { useUpdateFeedback } from "./update-feedback-context";
import { Spinner } from "@/shared/ui/spinner";
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { ArrowDown, Check } from "lucide-react";
import { ScrollArea as ScrollAreaPrimitive } from "radix-ui";

import { ScrollBar } from "@/shared/ui/scroll-area";
import { cn } from "@/shared/lib/utils";
import { useListPosition } from "@/shared/ui/interaction/useListPosition";

const THRESHOLD = 64; // px of pull (after damping) needed to trigger a refresh
const MAX = 96; // max visual pull
const DAMP = 0.5; // resistance: finger travel → visual travel

type RefreshPhase = "idle" | "pending" | "success" | "error";

function useListRefresh(onRefresh: () => Promise<void | boolean>) {
  const [phase, setPhase] = useState<RefreshPhase>("idle");
  const active = useRef<symbol | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => {
    active.current = null;
    clearTimeout(timer.current);
  }, []);

  async function run() {
    if (active.current) return;
    const request = Symbol();
    active.current = request;
    setPhase("pending");
    try {
      // A false result means the resource owns recovery, including Retry.
      if (await onRefresh() === false) {
        if (active.current === request) { active.current = null; setPhase("idle"); }
        return;
      }
    } catch {
      if (active.current === request) {
        active.current = null;
        setPhase("error");
      }
      return;
    }
    if (active.current !== request) return;
    setPhase("success");
    timer.current = setTimeout(() => {
      active.current = null;
      setPhase("idle");
    }, 600);
  }
  return { phase, run, busy: phase === "pending" || phase === "success" };
}

export function PullToRefresh({ onRefresh, scrollKey, className, children }: {
  onRefresh: () => Promise<void | boolean>;
  scrollKey?: string;
  className?: string;
  children: ReactNode;
}) {
  const refresh = useListRefresh(onRefresh);
  const updating = useUpdateFeedback();
  const scrollRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const isBusy = useEffectEvent(() => refresh.busy);
  const runRefresh = useEffectEvent(() => { void refresh.run(); });
  const held = refresh.busy && !updating;
  const status = updating ? "" : refresh.phase === "pending" ? "Refreshing…"
    : refresh.phase === "success" ? "Refreshed" : ready ? "Release to refresh" : "";

  useListPosition(scrollRef, scrollKey);

  // The top padding tracks the toolbar. When a notice makes it taller, keep
  // readers already at the end above search without following new list items.
  useEffect(() => {
    const viewport = scrollRef.current;
    const content = contentRef.current;
    if (!viewport || !content) return;
    let inset: number | undefined;
    const observer = new ResizeObserver(([{ contentRect }]) => {
      const growth = contentRect.y - (inset ?? contentRect.y);
      inset = contentRect.y;
      if (growth <= 0 || viewport.scrollTop <= 0) return;
      const end = viewport.scrollHeight - viewport.clientHeight;
      if (Math.abs(end - viewport.scrollTop - growth) <= 1) viewport.scrollTop = end;
    });
    observer.observe(content, { box: "border-box" });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    const frame = frameRef.current;
    if (!el || !frame) return;

    let start: { x: number; y: number } | undefined;
    let distance = 0;

    const reset = () => {
      start = undefined;
      distance = 0;
      frame.style.removeProperty("--list-pull");
      frame.style.removeProperty("--pull-progress");
      frame.removeAttribute("data-pulling");
      setReady(false);
    };

    const onStart = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!isBusy() && event.touches.length === 1 && el.scrollTop <= 0) {
        start = { x: touch.clientX, y: touch.clientY };
      } else if (start) reset();
    };
    const onMove = (event: TouchEvent) => {
      if (!start) return;
      const touch = event.touches[0];
      if (isBusy() || el.scrollTop > 0 || event.touches.length !== 1) return reset();
      const dy = touch.clientY - start.y;
      if (!distance) {
        const dx = Math.abs(touch.clientX - start.x);
        if (Math.max(dx, Math.abs(dy)) < 10) return;
        if (dy <= 0 || dx > dy) return reset();
      }
      if (event.cancelable) event.preventDefault();
      const next = Math.min(MAX, Math.max(0, dy * DAMP));
      if ((distance >= THRESHOLD) !== (next >= THRESHOLD)) setReady(next >= THRESHOLD);
      distance = next;
      frame.dataset.pulling = "";
      frame.style.setProperty("--list-pull", `${distance}px`);
      frame.style.setProperty("--pull-progress", String(Math.min(1, distance / THRESHOLD)));
    };
    const onEnd = () => {
      if (!start) return;
      if (distance >= THRESHOLD) runRefresh();
      reset();
    };
    const onCancel = () => { if (start) reset(); };

    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd, { passive: true });
    el.addEventListener("touchcancel", onCancel, { passive: true });
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onCancel);
    };
  }, []);

  return (
    <ScrollAreaPrimitive.Root ref={frameRef} data-held={held || undefined}
      className={cn("list-refresh relative flex flex-col overflow-hidden", className)}>
      <div className="list-refresh-indicator pointer-events-none absolute inset-x-0 top-0 z-10 flex justify-center" aria-hidden="true">
        <span className={cn("grid size-9 place-items-center rounded-full border bg-card text-muted-foreground shadow-sm",
          (ready || held) && "border-primary text-primary")}>
          {refresh.phase === "pending" ? <Spinner /> : refresh.phase === "success" ? <Check className="size-4" />
            : <ArrowDown className="list-refresh-arrow size-4" />}
        </span>
      </div>
      <span role="status" className="sr-only">{status}</span>
      {/* Reserve real space while loading so even the last row remains reachable. */}
      <div aria-hidden="true" className="list-refresh-space shrink-0" />
      <ScrollAreaPrimitive.Viewport ref={scrollRef} style={{ overflowAnchor: "none" }}
        className="isolate min-h-0 w-full flex-1 overscroll-contain">
        <div ref={contentRef} className="list-refresh-content">
          {refresh.phase === "error" && <p role="alert" className="px-4 py-2 text-sm text-destructive">Could not refresh. Try again.</p>}
          {children}
        </div>
      </ScrollAreaPrimitive.Viewport>
      <ScrollBar />
    </ScrollAreaPrimitive.Root>
  );
}
