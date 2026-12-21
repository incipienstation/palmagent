import type { ReactNode } from "react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Maximize2, X } from "lucide-react";
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Text } from "../primitives/layout";
import { OverlayHeader } from "../patterns/OverlayHeader";

// Only the opened view owns vertical scrolling. The inline preview stays
// mounted so closing restores focus without shifting the surrounding reply.
export function ReadingView({ kind, title, children }: {
  kind: "code" | "table"; title: string; children: (close: ReactNode) => ReactNode;
}) {
  const label = kind === "code" ? "Expand code" : "Expand table";
  return <Dialog>
    <DialogTrigger asChild>
      <Button type="button" variant="ghost" size={kind === "code" ? "icon-sm" : "sm"}
        className={kind === "table" ? "text-xs text-muted-foreground" : undefined} aria-label={label} title={label}>
        <Maximize2 />{kind === "table" && label}
      </Button>
    </DialogTrigger>
    <DialogContent showClose={false} aria-describedby={undefined} layout="page"
      className="pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]">
      <div className="mx-auto flex w-full max-w-6xl min-h-0 flex-1 flex-col">
        {kind === "code" && <DialogTitle className="sr-only">{title}</DialogTitle>}
        {children(<DialogClose asChild>
          <Button type="button" variant="ghost" size="icon-lg" aria-label="Close" title="Close"><X /></Button>
        </DialogClose>)}
      </div>
    </DialogContent>
  </Dialog>;
}

export function ReplyTable({ children }: { children: ReactNode }) {
  // Keep identifiers intact. A wide value can scroll inside either view.
  const table = (expanded: boolean) => <Text asChild variant="detail">
    <table className={cn("w-full break-keep leading-relaxed [overflow-wrap:normal] [&_code]:whitespace-nowrap [&_code]:bg-transparent [&_code]:px-0",
      expanded
        ? "border-separate border-spacing-0 [&_thead]:sticky [&_thead]:top-0 [&_thead]:bg-background [&_:is(td,th)]:px-2 sm:[&_:is(td,th)]:px-4 [&_:is(td,th)]:py-3"
        : "border-collapse [&_tr>:not(:first-child)]:pl-4 @max-[20rem]/table:[&_tr>:not(:first-child)]:pl-3")}>
      {children}
    </table>
  </Text>;
  return <div className="mt-4 min-w-0">
    <ScrollArea orientation="horizontal" type="auto" className="@container/table [--scrollbar-size:0.375rem]"
      viewportProps={{ tabIndex: 0, "aria-label": "Table", className: "scroll-fade-x" }}>
      {table(false)}
    </ScrollArea>
    <div className="-mr-2 flex justify-end">
      <ReadingView kind="table" title="Table">{close => <>
        <OverlayHeader title={<DialogTitle>Table</DialogTitle>} close={close} className="px-4 py-2" />
        <div tabIndex={0} role="region" aria-label="Table contents"
          className="native-scrollbar min-h-0 flex-1 overflow-auto overscroll-contain focus-visible:inset-focus">
          {table(true)}
        </div>
      </>}</ReadingView>
    </div>
  </div>;
}
