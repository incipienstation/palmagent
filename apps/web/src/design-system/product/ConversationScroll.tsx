import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { ArrowDown } from "lucide-react";
import { cn } from "@/shared/lib/utils";
import { IconButton } from "@/shared/ui/button";
import { ScrollArea } from "@/shared/ui/scroll-area";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/shared/ui/tooltip";

// Small height corrections near the bottom should not make the button flicker.
export function showLatestButton(gap: number, shown: boolean) {
  return gap > (shown ? 80 : 120);
}

export function JumpToLatest({ viewport, visible, scrolling, label = "Scroll to bottom", onJump }: {
  viewport: RefObject<HTMLElement | null>;
  visible: boolean;
  scrolling?: boolean;
  label?: string;
  onJump(): void;
}) {
  return <Tooltip>
    <TooltipTrigger asChild>
      <IconButton variant="floating" size="default" aria-label={label} hidden={!visible}
        className={cn("absolute bottom-[calc(0.75rem+var(--dock-bottom,0px))] left-1/2 -translate-x-1/2 rounded-full after:absolute after:-inset-1 after:rounded-full [&[hidden]]:hidden transition-opacity duration-150 motion-reduce:transition-none",
          scrolling && "pointer-events-none opacity-0 duration-0 focus:pointer-events-auto focus:opacity-100")}
        onMouseDown={event => event.preventDefault()}
        onClick={event => {
          if (document.activeElement === event.currentTarget) viewport.current?.focus({ preventScroll: true });
          onJump();
        }}>
        <ArrowDown />
      </IconButton>
    </TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>;
}

// Side replies fit in an ordinary scroll area. Follow changes to the reply,
// composer and available height only while the reader is at the end.
export function SideConversation({ viewport, children }: {
  viewport: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}) {
  const content = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const [showJump, setShowJump] = useState(false);
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el || !content.current) return;
    const sync = () => {
      if (!el.clientHeight) return;
      if (following.current) el.scrollTop = el.scrollHeight;
      const gap = el.scrollHeight - el.clientHeight - el.scrollTop;
      setShowJump(shown => showLatestButton(gap, shown));
    };
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    observer.observe(content.current, { box: "border-box" });
    sync();
    return () => observer.disconnect();
  }, [viewport]);

  return <div className="dock-scroll relative flex min-h-0 flex-1 flex-col">
    <ScrollArea className="flex-1" viewportProps={{
      className: "scroll-pt-(--pds-header-height) scroll-pb-(--dock-bottom)",
      ref: viewport, "aria-label": "Side conversation", onScroll: event => {
        const el = event.currentTarget;
        if (!el.clientHeight) return;
        const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
        following.current = gap < 64;
        setShowJump(shown => showLatestButton(gap, shown));
      },
    }}>
      <div ref={content} className="flex flex-col px-4 pt-[calc(var(--pds-header-height)+0.75rem)] pb-[calc(0.75rem+var(--dock-bottom,0px))]">
        {children}
      </div>
    </ScrollArea>
    <JumpToLatest viewport={viewport} visible={showJump} onJump={() => {
      following.current = true;
      const el = viewport.current;
      if (el) el.scrollTop = el.scrollHeight;
    }} />
  </div>;
}
