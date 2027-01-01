import { useContext, useId, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, CircleAlert, Gauge, Minimize2 } from "lucide-react";
import { AGENT_NAMES, contextRemaining, type AccountLimits, type TaskState } from "@palmagent/shared";
import { AccountLimitDetails, accountLimitGroups, duration, windowState } from "@/components/AccountLimits";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";
import { Progress } from "@/shared/ui/progress";
import { Pending, Spinner } from "@/shared/ui/spinner";
import { Separator } from "@/shared/ui/separator";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/shared/ui/sheet";
import { DetailSection } from "@/shared/ui/patterns/Detail";
import { Inline, Stack, Text } from "@/shared/ui/primitives/layout";
import { UsageNoticeTarget } from "./ComposerField";

function percent(value: number) { return `${Number(value.toFixed(1))}%`; }

function ContextGauge({ remaining, className }: { remaining: number; className: string }) {
  return <svg aria-hidden="true" viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="2">
    <circle cx="8" cy="8" r="6" opacity="0.2" />
    <circle cx="8" cy="8" r="6" pathLength="100" strokeDasharray={`${remaining} 100`} transform="rotate(-90 8 8)" />
  </svg>;
}

function WindowSummary({ name, expired, remaining, low, stale }: ReturnType<typeof windowState> & { name: string; stale: boolean }) {
  const value = expired ? "Awaiting refresh" : remaining === null ? "Unknown" : percent(remaining);
  return <span className={cn("inline-flex items-center gap-1 whitespace-nowrap", low && "text-destructive")}>
    <span>{name}</span>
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
  const windows = (primary?.windows ?? []).map(({ name, limit }) => ({
    name, resetsAt: limit.resetsAt, ...windowState(limit, now, stale),
  }));
  const usage = task.contextUsage;
  const remaining = compactionLabel ? null : contextRemaining(usage);
  const contextLow = remaining !== null && remaining <= 10;
  const unavailable = failed || report?.state === "error";
  const warning = contextLow || windows.some(window => window.low);
  const attention = warning || !!compactionLabel || stale || unavailable || usage?.stale ||
    windows.some(window => window.expired || window.remaining === null);
  const noticeTarget = useContext(UsageNoticeTarget);
  const toolbar = noticeTarget !== undefined;
  const showContext = remaining !== null || !!usage?.stale;
  const limitsOnly = !showContext && !compactionLabel;
  const showLimits = windows.length > 0 && (attention || limitsOnly);
  const contextValue = remaining === null ? "—" : percent(remaining);
  const contextLabel = remaining === null ? contextValue : `${contextValue} left`;
  const accountTitle = `${AGENT_NAMES[task.agent]} account limits`;
  const accountState = unavailable ? "Limits unavailable" : !report ? "Checking limits…"
    : report.state === "ready" ? accountTitle : "Limits not reported";
  const accountLabel = !report && !unavailable ? <Pending>{accountState}</Pending> : accountState;
  const meterLabel = [
    compactionLabel ?? (remaining !== null ? `Context ${contextLabel}` : usage?.stale ? "Waiting for an updated context reading." : null),
    unavailable ? accountState : stale ? "Outdated" : null,
    showLimits && windows.map(({ name, remaining, expired }) =>
      `${name} ${expired ? "Awaiting refresh" : remaining === null ? "Unknown" : `${percent(remaining)} left`}`).join(" · "),
    limitsOnly && !showLimits && !unavailable && accountState,
  ].filter(Boolean).join(" · ");

  return <Sheet open={open} onOpenChange={setOpen}>
    {noticeTarget && warning && createPortal(
      <div role="status" className="flex w-fit flex-wrap gap-x-3 rounded-2xl bg-background px-3 py-1.5 text-xs font-medium text-destructive tabular-nums">
        {contextLow && <span>Context {contextLabel}</span>}
        {windows.map(({ name, remaining, low, resetsAt }, index) => low && remaining !== null &&
          <span key={index}>{name} {percent(remaining)} left{resetsAt !== null && ` · Resets in ${duration(resetsAt - now)}`}</span>)}
      </div>, noticeTarget)}
    <section data-usage aria-label="Session usage" className={cn("min-w-0 max-w-full", toolbar ? "composer-toolbar order-3 shrink-0" : "w-fit")}>
      <SheetTrigger asChild>
        <Button type="button" ref={triggerRef} variant="ghost" shape="pill" aria-label="Usage details" aria-describedby={summaryId}
          title={meterLabel}
          className={cn("relative gap-1.5 focus-visible:inset-focus", toolbar
            ? "h-(--pds-touch) min-w-(--pds-touch) p-0 @min-[32rem]/conversation:w-auto @min-[32rem]/conversation:px-2.5"
            : "h-auto min-h-9 max-w-full justify-start border-border bg-background px-3 py-0.5 shadow-xs pointer-coarse:after:absolute pointer-coarse:after:-inset-y-1 pointer-coarse:after:inset-x-0")}>
          {toolbar ? <>
            <span id={summaryId} className="sr-only">{meterLabel}</span>
            {compactionLabel ? <span role="status" className="inline-flex items-center gap-1.5">
              <Spinner className="size-5" /><span className="sr-only @min-[32rem]/conversation:not-sr-only">{compactionLabel}</span>
            </span> : remaining !== null ? <ContextGauge remaining={remaining} className={cn("size-5", contextLow ? "text-destructive" : "text-primary")} /> :
              <Gauge className="size-5" />}
            {unavailable && <CircleAlert aria-hidden className="absolute top-1 right-1 size-3 rounded-full bg-background text-destructive" />}
            {remaining !== null && <span aria-hidden className={cn("hidden text-[0.8125rem] font-normal tabular-nums @min-[32rem]/conversation:inline", contextLow ? "text-destructive" : "text-muted-foreground")}>{contextLabel}</span>}
          </> : <>
            <span id={summaryId} className="flex min-w-0 flex-1 flex-col gap-0.5 text-left text-xs/4 font-normal text-muted-foreground">
              <span className="flex flex-wrap items-center gap-x-2">
                {compactionLabel ? <span role="status" className="flex"><Pending>{compactionLabel}</Pending></span> :
                  showContext && <span className={cn("inline-flex items-center gap-1", contextLow && "text-destructive")} aria-label={`Context ${contextLabel}`}>
                    {remaining !== null && <ContextGauge remaining={remaining} className={cn("size-4", !contextLow && "text-primary")} />}
                    <span>Context</span>
                    <span className={cn("font-medium tabular-nums", remaining !== null && !contextLow && "text-foreground")}>{contextLabel}</span>
                  </span>}
                {limitsOnly && showLimits && !stale && <span className="inline-flex items-center gap-1"><Gauge className="size-4" />Remaining</span>}
                {showLimits ? <span className="inline-flex flex-wrap items-center gap-x-2.5">
                  {stale ? <span>Outdated</span> : !limitsOnly && <span className="sr-only">Remaining</span>}
                  {windows.map((window, index) => <WindowSummary key={index} {...window} stale={stale} />)}
                </span> : (limitsOnly || unavailable) && <span>{accountLabel}</span>}
              </span>
              {windows.map(({ name, low, resetsAt }, index) => low && resetsAt !== null &&
                <span key={index} className="whitespace-normal leading-tight text-destructive">
                  {name} low · Resets in {duration(resetsAt - now)}
                </span>)}
            </span>
            <ChevronRight className="size-4 text-muted-foreground" />
          </>}
        </Button>
      </SheetTrigger>
    </section>
    <SheetContent aria-describedby={undefined} onCloseAutoFocus={event => {
      if (compactAfterClose.current) { event.preventDefault(); compactAfterClose.current = false; triggerRef.current?.focus({ preventScroll: true }); onCompact(); }
    }}>
      <SheetHeader>
        <SheetTitle>Session usage</SheetTitle>
      </SheetHeader>
      <SheetBody className="flex flex-col gap-4 dark:[--pds-feedback-track:var(--input)]">
        <DetailSection label="Session context" title="Session context">
          <Stack gap="related">
            {remaining !== null ? <>
              <Text variant="reading" weight="medium" tabular tone={contextLow ? "danger" : "default"}>{contextValue} context remaining</Text>
              <Progress aria-hidden value={remaining} low={contextLow} className="h-1.5" />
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
