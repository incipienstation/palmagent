import type { ReactNode } from "react";
import { CircleAlert } from "lucide-react";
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
    return <Alert role="group" variant="destructive" className={cn("border-transparent bg-danger-subtle px-3 text-on-danger-subtle", className)} aria-busy={retry?.busy}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-[1_1_12rem] items-start gap-2">
          <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          <div className="min-w-0">
            <div role="alert">{children}</div>
            {retry?.busy && retry.pendingLabel && <Status pending>{retry.pendingLabel}</Status>}
          </div>
        </div>
        {retry && <Button type="button" variant="outline" shape="pill" className="h-auto min-h-(--pds-control-height) max-w-full whitespace-normal py-1.5"
          disabled={retry.busy} onClick={retry.onRetry}>
          {retry.busy && !retry.pendingLabel ? <Pending>{retry.label ?? "Retry"}</Pending> : retry.label ?? "Retry"}
        </Button>}
      </div>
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
