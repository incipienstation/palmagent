import { useContext, useId, useRef, useState, type RefObject } from "react";
import { ChevronRight, Gauge, Minimize2 } from "lucide-react";
import { AGENT_NAMES, contextRemaining, type AccountLimits, type TaskState } from "@palmagent/shared";
import { AccountLimitDetails, accountLimitGroups, duration, windowState } from "@/components/AccountLimits";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Pending } from "@/components/ui/spinner";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { UsageLayout } from "./ComposerField";

function ContextGauge({ remaining, className }: { remaining: number; className: string }) {
  return <svg aria-hidden="true" viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="2">
    <circle cx="8" cy="8" r="6" opacity="0.2" />
    <circle cx="8" cy="8" r="6" pathLength="100" strokeDasharray={`${remaining} 100`} transform="rotate(-90 8 8)" />
  </svg>;
}

function WindowSummary({ name, expired, remaining, low, stale }: ReturnType<typeof windowState> & { name: string; stale: boolean }) {
  const value = expired ? "Awaiting refresh" : remaining === null ? "Unknown" : `${Number(remaining.toFixed(1))}%`;
  return <span className={cn("inline-flex items-center gap-1 whitespace-nowrap", low && "text-destructive")}>
    {name === "Weekly" ? <>
      <span className="@max-[19rem]/usage:sr-only">Weekly</span>
      <span aria-hidden className="hidden @max-[19rem]/usage:inline">7d</span>
    </> : <span>{name}</span>}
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
  const attention = !!compactionLabel || stale || unavailable || usage?.stale || contextLow ||
    windows.some(window => window.low || window.expired || window.remaining === null);
  const layout = useContext(UsageLayout);
  const inline = layout === "toolbar" && !attention;
  const row = layout !== null && !inline;
  const showContext = remaining !== null || !!usage?.stale;
  const limitsOnly = !showContext && !compactionLabel;
  const showLimits = windows.length > 0 && (row || attention || limitsOnly);
  const contextValue = remaining === null ? "—" : `${Number(remaining.toFixed(1))}%`;
  const contextLabel = remaining === null ? contextValue : `${contextValue} left`;
  const accountTitle = `${AGENT_NAMES[task.agent]} account limits`;
  const accountLabel = unavailable ? "Limits unavailable" : !report ? <Pending>Checking limits…</Pending>
    : report.state === "ready" ? accountTitle : "Limits not reported";

  return <Sheet open={open} onOpenChange={setOpen}>
    <section data-usage aria-label="Session usage" className={cn("min-w-0 max-w-full",
      row ? "@container/usage order-first w-full pb-1" : inline ? "composer-toolbar order-3 shrink-0" : "w-fit")}>
      <SheetTrigger asChild>
        <Button type="button" ref={triggerRef} variant="ghost" shape="pill" aria-label="Usage details" aria-describedby={summaryId}
          title={remaining === null ? "Session usage" : `Context ${contextLabel}`}
          className={cn("relative gap-1.5 focus-visible:inset-focus", inline ? "size-(--pds-touch) p-0" :
            "h-auto min-h-9 max-w-full justify-start px-3 py-0.5 pointer-coarse:after:absolute pointer-coarse:after:-inset-y-1 pointer-coarse:after:inset-x-0",
            row && "w-full @max-[19rem]/usage:gap-1 @max-[19rem]/usage:px-2.5", layout === null && "border-border bg-background shadow-xs")}>
          {inline && (remaining === null ? <Gauge className="size-5" /> : <ContextGauge remaining={remaining} className="size-5 text-primary" />)}
          <span id={summaryId} className={inline ? "sr-only" : "flex min-w-0 flex-1 flex-col gap-0.5 text-left text-xs/4 font-normal text-muted-foreground"}>
            <span className={cn("flex flex-wrap items-center gap-x-2", row && "justify-between")}>
              {compactionLabel ? <span role="status" className="flex"><Pending>{compactionLabel}</Pending></span> :
                showContext && <span className={cn("inline-flex items-center gap-1", contextLow && "text-destructive")} aria-label={`Context ${contextLabel}`}>
                  {remaining !== null && !inline && <ContextGauge remaining={remaining} className={cn("size-4", !contextLow && "text-primary")} />}
                  <span>Context</span>
                  <span className={cn("font-medium tabular-nums", remaining !== null && !contextLow && "text-foreground")}>{contextLabel}</span>
                </span>}
              {limitsOnly && showLimits && !stale && <span className="inline-flex items-center gap-1"><Gauge className="size-4" />Remaining</span>}
              {showLimits ? <span className="inline-flex flex-wrap items-center gap-x-2.5 @max-[19rem]/usage:gap-x-2">
                {stale ? <span>Outdated</span> : !limitsOnly && <span className="sr-only">Remaining</span>}
                {windows.map((window, index) => <WindowSummary key={index} {...window} stale={stale} />)}
              </span> : (limitsOnly || unavailable) && <span>{accountLabel}</span>}
            </span>
            {windows.map(({ name, low, resetsAt }, index) => low && resetsAt !== null &&
              <span key={index} className={cn("whitespace-normal leading-tight text-destructive", row && "text-right")}>
                {name} low · Resets in {duration(resetsAt - now)}
              </span>)}
          </span>
          {!inline && <ChevronRight className="size-4 text-muted-foreground" />}
        </Button>
      </SheetTrigger>
      {row && <div className="mx-3 border-b" />}
    </section>
    <SheetContent aria-describedby={undefined} onCloseAutoFocus={event => {
      if (compactAfterClose.current) { event.preventDefault(); compactAfterClose.current = false; triggerRef.current?.focus({ preventScroll: true }); onCompact(); }
    }}>
      <SheetHeader>
        <SheetTitle>Session usage</SheetTitle>
      </SheetHeader>
      <SheetBody className="flex flex-col gap-4">
        <section aria-label="Session context" className="flex flex-col gap-3 text-sm">
          <div className="flex flex-col gap-2">
            <h3 className={cn("font-semibold tabular-nums", contextLow && "text-destructive")}>
              {remaining === null ? "Session context" : `${contextValue} context remaining`}
            </h3>
            {remaining !== null ? <Progress aria-hidden value={remaining} className={cn("h-1.5 dark:bg-foreground/15", contextLow && "[--pds-feedback-progress:var(--destructive)]")} />
              : <p>{compactionLabel ? <Pending>{compactionLabel}</Pending> : usage?.stale ? "Waiting for an updated context reading." : usage ? "Context capacity unknown." : "Context not reported yet."}</p>}
            {usage && <>
              <p className="tabular-nums">{usage.stale || compactionLabel ? "Last reading: " : ""}{usage.usedTokens.toLocaleString()} / {usage.windowTokens?.toLocaleString() ?? "unknown"} tokens used</p>
              <p className="text-xs text-muted-foreground">Updated {new Date(usage.updatedAt).toLocaleTimeString()}</p>
            </>}
          </div>
          <Button variant="outline" disabled={!!compactReason} onClick={() => { compactAfterClose.current = true; setOpen(false); }}><Minimize2 data-icon="inline-start" />Compact context</Button>
          {compactReason && <p className="text-muted-foreground">{compactReason}</p>}
        </section>
        <Separator />
        <section aria-label="Account limits" className="flex flex-col gap-3">
          <h3 className="wrap-anywhere text-sm font-semibold">{accountTitle}
            {task.sessionControl?.accountName && <span className="font-normal text-muted-foreground"> · {task.sessionControl.accountName}</span>}
          </h3>
          {report?.state === "ready" ? <>
            <p className="text-xs text-muted-foreground">Shared across sessions · Checked {new Date(report.checkedAt).toLocaleTimeString()}</p>
            <AccountLimitDetails report={report} now={now} />
          </> : <p className="text-sm text-muted-foreground">{accountLabel}</p>}
        </section>
      </SheetBody>
    </SheetContent>
  </Sheet>;
}
