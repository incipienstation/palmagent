import type { ReactNode } from "react";
import { CircleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Pending } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { Text } from "../primitives/layout";

type Message = { children: ReactNode; className?: string };
export type Retry = { onRetry(): void; busy: boolean; label?: string; ariaLabel?: string; pendingLabel?: string };

export function Feedback(props: Message & (
  | { state: "pending" | "success" | "notice" }
  | { state: "error"; retry?: Retry; title?: string; blocking?: boolean }
)) {
  const { state, children, className } = props;
  if (state === "error") {
    const { retry, title, blocking } = props;
    return <div role="alert" className={cn("flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2 text-sm wrap-anywhere",
      blocking && "flex-col justify-center gap-3 py-10 text-center", className)}>
      <div className={cn("flex min-w-0 items-start gap-2", blocking ? "max-w-sm flex-col items-center" : "flex-[1_1_9rem]")}>
        <CircleAlert aria-hidden className={cn("shrink-0 text-(--pds-feedback-error)", blocking ? "size-6" : "mt-0.5 size-4")} />
        <div className="min-w-0 max-w-full">
          {title && <div className={cn("font-medium text-foreground", blocking && "mb-1 text-base")}>{title}</div>}
          <div className={title ? "text-muted-foreground" : "text-foreground"}>{children}</div>
        </div>
      </div>
      {retry && <Button type="button" variant="outline" shape="pill" aria-label={retry.ariaLabel} pending={retry.busy}
        className={cn("h-auto min-h-(--pds-control-height) max-w-full whitespace-normal py-1.5", !blocking && "ml-auto")}
        onClick={retry.onRetry}>{retry.label ?? "Retry"}</Button>}
      {retry?.busy && retry.pendingLabel && <span role="status" className="sr-only">{retry.pendingLabel}</span>}
    </div>;
  }
  return <Text role="status" variant="detail" tone={state === "success" ? "success" : "muted"} className={className}>
    {state === "pending" ? <Pending>{children}</Pending> : children}
  </Text>;
}

// A mutation can be pending, fail or finish. Only its owner can decide whether replay is safe.
export function ActionFeedback({ pending, pendingLabel, error, success, retry, className }: {
  pending: boolean; pendingLabel?: string; error?: ReactNode; success?: ReactNode;
  retry?: Omit<Retry, "busy">; className?: string;
}) {
  if (error && (!pending || retry)) return <Feedback state="error" className={className}
    retry={retry && { pendingLabel, ...retry, busy: pending }}>{error}</Feedback>;
  if (pending) return pendingLabel ? <Feedback state="pending" className={className}>{pendingLabel}</Feedback> : null;
  return success ? <Feedback state="success" className={className}>{success}</Feedback> : null;
}

export function LoadError({ children, className, ...retry }: Message & Retry) {
  return <Feedback state="error" className={className} retry={retry}>{children}</Feedback>;
}

export function Status({ children, pending, className }: Message & { pending?: boolean }) {
  return <Feedback state={pending ? "pending" : "notice"} className={cn("block", className)}>{children}</Feedback>;
}
