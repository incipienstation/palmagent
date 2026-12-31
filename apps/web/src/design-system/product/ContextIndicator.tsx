import { Pending } from "@/components/ui/spinner";
import { createPortal } from "react-dom";
import { UsageTarget } from "./ConversationDock";
import { useContext, useId, useRef, useState, type ComponentProps, type RefObject } from "react";
import { Gauge, Minimize2, ChevronDown } from "lucide-react";
import { AGENT_NAMES, contextRemaining, type AccountLimits, type LimitWindow, type TaskState } from "@palmagent/shared";
import { AccountLimitDetails, accountLimitGroups, duration, windowState } from "@/components/AccountLimits";
import { cn } from "@/lib/utils";
import { Button, IconButton } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { DetailSection } from "../patterns/Detail";
import { Inline, Stack, Text } from "../primitives/layout";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

function ContextTrigger({ children, ...props }: ComponentProps<typeof Button>) {
  return <Button type="button" variant="ghost" className="h-auto min-h-9 max-w-full justify-start relative rounded-[calc(var(--pds-touch)/2)] border-border bg-background px-3 py-0.5 pointer-coarse:after:absolute pointer-coarse:after:-inset-y-1 pointer-coarse:after:inset-x-0 shadow-xs hover:bg-muted" {...props}>
    {children}
    <ChevronDown data-icon="inline-end" className="text-muted-foreground" />
  </Button>;
}

function AllowanceGauge({ remaining }: { remaining: number }) {
  return <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3 shrink-0" fill="none" stroke="currentColor" strokeWidth="2">
    <circle cx="8" cy="8" r="6" opacity="0.2" />
    <circle cx="8" cy="8" r="6" pathLength="100" strokeDasharray={`${remaining} 100`} transform="rotate(-90 8 8)" />
  </svg>;
}

function WindowSummary({ name, limit, now, stale }: { name: string; limit: LimitWindow; now: number; stale: boolean }) {
  const { expired, remaining, low } = windowState(limit, now, stale);
  const value = expired ? "Awaiting refresh" : remaining === null ? "Unknown" : `${Number(remaining.toFixed(1))}%`;
  return <span className={cn("inline-flex items-center gap-1 whitespace-nowrap", low && "text-destructive")}>
    <span>{name}</span>
    {!expired && remaining !== null && <AllowanceGauge remaining={remaining} />}
    <span className={cn("tabular-nums", !stale && !expired && remaining !== null && !low && "text-foreground")}>{value}</span>
  </span>;
}

export function ContextIndicator({ task, report: received, failed, now, compactionLabel, compactReason, onCompact, triggerRef }: {
  task: Pick<TaskState, "agent" | "sessionControl" | "contextUsage">;
  report: AccountLimits | null; failed: boolean; now: number;
  compactionLabel?: string; compactReason?: string; onCompact(): void; triggerRef: RefObject<HTMLButtonElement | null>;
}) {
  const report = received?.agent === task.agent ? received : null;
  const summaryId = useId();
  const [open, setOpen] = useState(false);
  const compactAfterClose = useRef(false);
  const stale = !!report && now - report.checkedAt > 360_000;
  const [primary] = accountLimitGroups(report);
  const available = primary?.windows ?? [];
  const lowWindows = available.filter(({ limit }) => windowState(limit, now, stale).low && limit.resetsAt !== null);
  const usage = task.contextUsage;
  const remaining = compactionLabel ? null : contextRemaining(usage);
  const target = useContext(UsageTarget);
  const attention = !!compactionLabel || stale || failed || report?.state === "error" || usage?.stale ||
    (remaining !== null && remaining <= 10) || available.some(({ limit }) => {
      const state = windowState(limit, now, stale);
      return state.low || state.expired || state.remaining === null;
    });
  const inline = !attention && target;
  const showRemaining = remaining === null && !compactionLabel && available.length === 1 && !lowWindows.length;
  const showLimits = attention || remaining === null;
  const contextValue = remaining === null ? "—" : `${Number(remaining.toFixed(1))}%`;
  const contextLabel = remaining === null ? contextValue : `${contextValue} left`;
  const accountTitle = `${AGENT_NAMES[task.agent]} account limits`;
  const accountLabel = !report ? failed ? "Limits unavailable" : <Pending>Checking limits…</Pending>
    : report.state !== "ready" ? report.state === "error" ? "Limits unavailable" : "Limits not reported"
    : accountTitle;
  const trigger = <section aria-label="Session usage" className="w-fit max-w-full min-w-0">
    <SheetTrigger asChild>
      {inline ? <IconButton ref={triggerRef} aria-label="Usage details" aria-describedby={remaining === null ? undefined : summaryId}
        title={remaining === null ? "Session usage" : `Context ${contextLabel}`}>
        <Gauge />
        {remaining !== null && <span id={summaryId} className="sr-only">Context {contextLabel}</span>}
      </IconButton> : <ContextTrigger ref={triggerRef} aria-label="Usage details" aria-describedby={summaryId}>
        <span id={summaryId} className="flex min-w-0 flex-1 flex-col gap-0.5 text-left text-xs/4 font-normal text-muted-foreground">
          <span className="flex flex-wrap items-center gap-x-2">
            {compactionLabel ? <span role="status" className="flex"><Pending>{compactionLabel}</Pending></span> : <span className={cn("inline-flex items-center gap-1 whitespace-nowrap", remaining === null && available.length > 0 && "sr-only")} aria-label={`Context ${contextLabel}`}>
              <span>Context</span>
              {remaining !== null && <AllowanceGauge remaining={remaining} />}
              <span className={cn("tabular-nums", remaining !== null && "text-foreground")}>{contextValue}{remaining !== null && <span className="sr-only"> left</span>}</span>
            </span>}
            {showLimits && (available.length ? <span className="inline-flex flex-wrap items-center gap-x-2">
              <span className={stale || showRemaining ? undefined : "sr-only"}>{stale ? "Outdated" : "Remaining"}</span>
              {available.map(({ name, limit }, index) => <WindowSummary key={index} name={name} limit={limit} now={now} stale={stale} />)}
            </span> : <span>{accountLabel}</span>)}
          </span>
          {lowWindows.map(({ name, limit }, index) => <span key={index} className="whitespace-normal leading-tight text-destructive">
            {name} low · Resets in {duration(limit.resetsAt! - now)}
          </span>)}
        </span>
      </ContextTrigger>}
    </SheetTrigger>
  </section>;
  return <Sheet open={open} onOpenChange={setOpen}>
    {inline ? createPortal(trigger, inline) : trigger}
    <SheetContent aria-describedby={undefined} onCloseAutoFocus={event => {
      if (compactAfterClose.current) { event.preventDefault(); compactAfterClose.current = false; triggerRef.current?.focus({ preventScroll: true }); onCompact(); }
    }}>
      <SheetHeader>
        <SheetTitle>Session usage</SheetTitle>
      </SheetHeader>
      <SheetBody className="flex flex-col gap-4">
        <DetailSection label="Session context" title="Session context">
          <Stack gap="related">
            {remaining !== null ? <>
              <Text variant="reading" weight="medium" tabular tone={remaining <= 10 ? "danger" : "default"}>{contextValue} context remaining</Text>
              <Progress aria-hidden value={remaining} low={remaining <= 10} className="h-1.5" />
            </> : <Text tone="muted">{compactionLabel ? <Pending>{compactionLabel}</Pending> : usage?.stale ? "Waiting for an updated context reading." : usage ? "Context capacity unknown." : "Context not reported yet."}</Text>}
            {usage && <Inline wrap gap="related" justify="between">
              <Text variant="note" tone="muted" tabular>{usage.stale || compactionLabel ? "Last reading: " : ""}{usage.usedTokens.toLocaleString()} / {usage.windowTokens?.toLocaleString() ?? "unknown"} tokens used</Text>
              <Text variant="note" tone="muted">Updated {new Date(usage.updatedAt).toLocaleTimeString()}</Text>
            </Inline>}
          </Stack>
          <Button variant="outline" shape="pill" className="mt-1 self-start" disabled={!!compactReason} onClick={() => { compactAfterClose.current = true; setOpen(false); }}><Minimize2 data-icon="inline-start" />Compact context</Button>
          {compactReason && <Text variant="note" tone="muted">{compactReason}</Text>}
        </DetailSection>
        <Separator />
        <DetailSection label="Account limits" title={accountTitle}
          action={task.sessionControl?.accountName && <Text variant="detail" tone="muted">{task.sessionControl.accountName}</Text>}>
          {report?.state === "ready" ? <>
            <AccountLimitDetails report={report} now={now} />
            <Text variant="note" tone="muted">Shared across sessions · Checked {new Date(report.checkedAt).toLocaleTimeString()}</Text>
          </> : <p className="text-sm text-muted-foreground">{accountLabel}</p>}
        </DetailSection>
      </SheetBody>
    </SheetContent>
  </Sheet>;
}
