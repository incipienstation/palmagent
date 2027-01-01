import type { ReactNode } from "react";
import { X } from "lucide-react";
import { DialogClose, DialogContent, DialogTitle } from "@/shared/ui/dialog";
import { IconButton } from "@/shared/ui/button";
import { cn } from "@/shared/lib/utils";
import { OverlayHeader } from "../overlay-header";
import { ActionFeedbackArea } from "./TransferActions";

// Keep a single dialog mounted across breakpoints. Each medium owns its
// scrolling or gestures inside the remaining space below the header.
export function ContentViewer({ variant = "page", children }: {
  variant?: "page" | "media" | "file"; children: ReactNode;
}) {
  return <DialogContent showClose={false} aria-describedby={undefined} layout={variant === "page" ? "page" : "panel"}
    className={cn("gap-0 p-0 sm:p-0",
      variant === "page" && "pt-(--safe-top) pr-[env(safe-area-inset-right)] pb-(--safe-bottom) pl-[env(safe-area-inset-left)]",
      variant === "media" && "max-w-5xl md:h-[min(80dvh,48rem)]",
      variant === "file" && "has-data-[code-block]:h-app has-data-[code-block]:max-w-6xl has-data-[pdf-preview]:h-app has-data-[pdf-preview]:max-w-4xl",
      variant !== "page" && "max-md:h-app max-md:w-full max-md:max-h-none max-md:rounded-none max-md:pt-(--safe-top) max-md:pr-[env(safe-area-inset-right)] max-md:pb-(--safe-bottom) max-md:pl-[env(safe-area-inset-left)]")}>
    {children}
  </DialogContent>;
}

export function ViewerControls({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return <div role="group" aria-label={label}
    className={cn("flex shrink-0 items-center justify-center gap-1", className)}>{children}</div>;
}

export function ViewerHeader({ title, actions, closeLabel = "Close", file = false }: {
  title: string; actions?: ReactNode; closeLabel?: string; file?: boolean;
}) {
  const start = file ? Math.max(title.lastIndexOf("/"), title.lastIndexOf("\\")) + 1 : 0;
  return <ActionFeedbackArea>
    <OverlayHeader className="py-2 pr-2 pl-4"
      title={<DialogTitle title={title} aria-label={title} className={file ? "text-sm leading-5" : "truncate"}>
        {file ? <span className="line-clamp-2">
          <span className="text-muted-foreground @max-[32rem]:sr-only">{title.slice(0, start)}</span>{title.slice(start)}
        </span> : title}
      </DialogTitle>}
      actions={actions && <ViewerControls label="Viewer actions">{actions}</ViewerControls>}
      close={<DialogClose asChild><IconButton aria-label={closeLabel} title="Close"><X /></IconButton></DialogClose>} />
  </ActionFeedbackArea>;
}
