import type { ReactNode } from "react";
import { CircleAlert, CircleHelp, X } from "lucide-react";
import { IconButton } from "@/shared/ui/button";
import { Feedback } from "@/shared/ui/patterns/Feedback";
import { Pending } from "@/shared/ui/spinner";
import { cn } from "@/shared/lib/utils";

export function HistoryFeedback({ initial, error, retry, paused }: {
  initial: boolean; error?: string; retry?: () => void; paused?: boolean;
}) {
  if (error) return <Feedback state="error" blocking={initial}
    title={initial ? "Couldn’t load conversation" : undefined}
    retry={retry && { busy: false, onRetry: retry, ariaLabel: initial ? "Retry loading conversation" : "Retry loading earlier messages" }}>
    {error}
  </Feedback>;
  return <div role="status" className="text-center text-xs leading-4 text-muted-foreground">
    {paused ? "Waiting for connection…" : <Pending>Loading earlier messages…</Pending>}
  </div>;
}

export function DraftFailure({ message, dismiss }: { message: string; dismiss(): void }) {
  return <div className="flex items-center rounded-2xl bg-background">
    <Feedback state="error" className="min-w-0 flex-1">{message}</Feedback>
    <IconButton aria-label="Dismiss send error" onMouseDown={event => event.preventDefault()} onClick={dismiss}><X /></IconButton>
  </div>;
}

// Keep the status attached to the user's message. Only the caller knows
// whether a receipt can be checked, retried or just dismissed.
export function DeliveryFeedback({ uncertain, detail, children }: {
  uncertain: boolean; detail: ReactNode; children: ReactNode;
}) {
  const Icon = uncertain ? CircleHelp : CircleAlert;
  return <div className="ml-auto mb-3 flex w-fit max-w-full flex-col items-end gap-1 font-sans text-sm">
    <div role="alert" className="max-w-md text-right wrap-anywhere">
      <div className="flex items-center justify-end gap-1.5 font-medium">
        <Icon aria-hidden className={cn("size-4 shrink-0", uncertain ? "text-warning" : "text-(--pds-feedback-error)")} />
        <span>{uncertain ? "Delivery unconfirmed" : "Not sent"}</span>
      </div>
      <div className="mt-0.5 text-muted-foreground">{detail}</div>
    </div>
    <div className="flex max-w-full flex-wrap items-center justify-end gap-1">{children}</div>
  </div>;
}
