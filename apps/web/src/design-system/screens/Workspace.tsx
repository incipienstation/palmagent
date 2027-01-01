import { useCallback, useState, type ReactNode } from "react";
import { cn } from "@/shared/lib/utils";
import { ShortConversation } from "../product/ConversationDock";
import { Page } from "@/shared/ui/patterns/Page";

export function Workspace({ desktop, navigation, children }: {
  desktop: boolean; navigation: ReactNode; children: ReactNode;
}) {
  return <div className={cn("flex h-full min-h-0 min-w-0", !desktop && "flex-col")}>
    {desktop && navigation}
    <div className="app-view min-h-0 min-w-0 flex-1">{children}</div>
    {!desktop && navigation}
  </div>;
}

// Keep both editors mounted. Each needs at least 24rem after the rail and
// secondary list take their share. A terminal can use more room than a chat.
export function ConversationScreen({ room, lang, panel, companion, children }: {
  room?: boolean; lang?: string; panel?: "terminal" | "chat"; companion?: ReactNode; children: ReactNode;
}) {
  const [short, setShort] = useState(false);
  const measure = useCallback((pane: HTMLDivElement | null) => {
    if (!pane) return;
    // Measure the available pane after the keyboard and navigation take space.
    // Ignore hidden sessions. Changes within the dock cannot resize this frame.
    const observer = new ResizeObserver(([{ contentRect }]) => {
      if (contentRect.height) setShort(contentRect.height < 32 * parseFloat(getComputedStyle(document.documentElement).fontSize));
    });
    observer.observe(pane);
    return () => observer.disconnect();
  }, []);
  return <ShortConversation value={short}><div ref={measure} lang={lang} data-fullscreen-panel={panel}
    className="[container:workspace/size] mx-auto flex h-full min-h-0 min-w-0 max-w-(--pds-page-workspace)">
    <div className={cn("@container/conversation min-h-0 min-w-0 flex-1", panel && "hidden @min-[48rem]/workspace:block")}>
      <Page width={room ? "room" : "standard"}>{children}</Page>
    </div>
    {companion && <div hidden={!panel} className={cn("@container/conversation min-h-0 min-w-0 flex-1 @min-[48rem]/workspace:border-l",
      // Keep the main reading column wider until it reaches its reading measure.
      panel === "chat" && "@min-[48rem]/workspace:flex-[0_0_clamp(24rem,38%,var(--pds-page-companion))]")}>
      {companion}
    </div>}
  </div></ShortConversation>;
}

// Floating controls share one parent with the transcript. Notices use the
// header inset first, leaving the first message a normal reading gap.
export function ConversationBody({ starting, notice, children }: { starting?: boolean; notice?: ReactNode; children: ReactNode }) {
  return <>
    {notice && <div className="shrink-0 pt-(--pds-header-height)">{notice}</div>}
    <div data-starting={starting || undefined} className={cn("relative flex min-h-0 min-w-0 flex-1 flex-col",
      // Balance the empty transcript with space below the editor. Keep the
      // same editor mounted when the first optimistic message arrives.
      starting && "@min-[30rem]/conversation:[@container_workspace_(height>=32rem)]:after:flex-1",
      notice && "[--pds-header-height:0px]")}>
      {children}
    </div>
  </>;
}
