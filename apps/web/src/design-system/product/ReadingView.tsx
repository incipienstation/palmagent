import type { ReactNode } from "react";
import { ScrollArea } from "@/shared/ui/scroll-area";
import { Maximize2 } from "lucide-react";
import { Dialog, DialogTrigger } from "@/shared/ui/dialog";
import { Button, IconButton } from "@/shared/ui/button";
import { cn } from "@/shared/lib/utils";
import { Text } from "@/shared/ui/primitives/layout";
import { ContentViewer, ViewerHeader } from "@/shared/ui/patterns/ContentViewer";

// Only the opened view owns vertical scrolling. The inline preview stays
// mounted so closing restores focus without shifting the surrounding reply.
export function ReadingView({ kind, children }: {
  kind: "code" | "table"; children: ReactNode;
}) {
  const label = kind === "code" ? "Expand code" : "Expand table";
  return <Dialog>
    <DialogTrigger asChild>
      {kind === "code" ? <IconButton size="sm" aria-label={label} title={label}><Maximize2 /></IconButton> :
        <Button type="button" variant="ghost" size="sm" className="text-xs text-muted-foreground" title={label}>
          <Maximize2 />{label}
        </Button>}
    </DialogTrigger>
    <ContentViewer>
      <div className="mx-auto flex w-full max-w-6xl min-h-0 flex-1 flex-col">{children}</div>
    </ContentViewer>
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
      <ReadingView kind="table">
        <ViewerHeader title="Table" />
        <div tabIndex={0} role="region" aria-label="Table contents"
          className="native-scrollbar min-h-0 flex-1 overflow-auto overscroll-contain focus-visible:inset-focus">
          {table(true)}
        </div>
      </ReadingView>
    </div>
  </div>;
}
