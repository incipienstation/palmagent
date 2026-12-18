import type { ReactNode } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Pending } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { Text } from "../primitives/layout";

type Message = { children: ReactNode; className?: string };
type Retry = { onRetry(): void; busy: boolean; label?: string; pendingLabel?: string };

export function Feedback(props: Message & (
  | { state: "pending" | "success" | "notice" }
  | { state: "error"; retry?: Retry }
)) {
  const { state, children, className } = props;
  if (state === "error") {
    const { retry } = props;
    return <Alert variant="destructive" className={className} aria-busy={retry?.busy}>
      <div>{children}</div>
      {retry?.busy && retry.pendingLabel && <Status pending>{retry.pendingLabel}</Status>}
      {retry && <Button type="button" variant="outline" className="h-auto min-h-(--pds-control-height) whitespace-normal"
        disabled={retry.busy} onClick={retry.onRetry}>
        {retry.busy && !retry.pendingLabel ? <Pending>{retry.label ?? "Retry"}</Pending> : retry.label ?? "Retry"}
      </Button>}
    </Alert>;
  }
  return <Text role="status" variant="detail" tone={state === "success" ? "success" : "muted"} className={className}>
    {state === "pending" ? <Pending>{children}</Pending> : children}
  </Text>;
}

export function LoadError({ children, className, ...retry }: Message & Retry) {
  return <Feedback state="error" className={className} retry={retry}>{children}</Feedback>;
}

export function Status({ children, pending, className }: Message & { pending?: boolean }) {
  return <Feedback state={pending ? "pending" : "notice"} className={cn("block", className)}>{children}</Feedback>;
}
