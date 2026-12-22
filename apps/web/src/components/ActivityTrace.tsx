import { LoadError, Status } from "@/design-system/patterns/Feedback";
import { useReadError } from "@/hooks/useReadError";
import type { UseInfiniteQueryResult } from "@tanstack/react-query";
import { traceStepTitle, type Activity, type ConversationItem, type LogItem, type TraceOperation, type TraceStep } from "@palmagent/shared";
import { useUpdateState } from "../update-state";
import { useTraceSteps, useTraceStepDetails, useLegacyTraceDetails } from "../hooks/useTraceDetails";
import { activityLabel } from "../transcript";
import { Button } from "./ui/button";
import { Activity as ActivityRow } from "@/design-system/product/Activity";
import { Trace } from "./ui/trace";
import type { ReactNode } from "react";

type Props = {
  activity: Activity; running: boolean; waiting?: boolean; sourceLog: LogItem[]; revision: number; taskId?: string; open: boolean; openSteps: Set<number>;
  onToggle: (activity: Activity, open: boolean) => void;
  onStepOpenChange: (key: number, open: boolean) => void;
  render: (row: ConversationItem) => ReactNode;
};

export function ActivityTrace({ activity, running: executing, waiting, sourceLog, revision, taskId, open, openSteps, onToggle, onStepOpenChange, render }: Props) {
  const query = useTraceSteps(taskId, activity.key, revision, open && !!activity.details, activity.disclosureKey);
  const [localCount, setLocalCount] = useUpdateState(`trace:${taskId}:${activity.disclosureKey ?? activity.key}:count`, 50);
  const steps = activity.details ? query.data?.pages.flatMap(page => page.steps) ?? [] : (activity.operations ?? []).slice(0, localCount);
  const running = executing && (activity.summary?.running ?? steps.find(step => step.state === "running")?.title);
  const label = activityLabel(activity);
  const showingStep = open && executing && steps.some(step => step.state === "running");
  return <Trace data-activity className="mb-2">
    <ActivityRow kind="tool" open={open} onOpenChange={next => onToggle(activity, next)}
      title={label}
      label={running ? `${label} · Running: ${running}` : executing && waiting ? label + " · Working" : label}
      status={!showingStep && (running || executing && waiting) ? "running" : undefined}>
      {activity.details && <TraceRead query={query} label="Loading activity…" />}
      <Trace>
        {steps.map(source => {
          const step = !executing && source.state === "running" ? { ...source, state: "unknown" as const } : source;
          const expanded = openSteps.has(step.key);
          return <ActivityRow key={step.key} step={step.key} open={expanded} title={traceStepTitle(step)}
            kind={step.kind === "tool" || step.kind === "reasoning" ? step.kind : "record"}
            status={step.state === "running" ? "running" : step.state === "error" ? "error" : undefined}
            onOpenChange={next => onStepOpenChange(step.key, next)}>
            {activity.details && taskId
              ? <StepDetails taskId={taskId} activityKey={activity.key} step={step} revision={revision} render={render} />
              : <LocalStepDetails taskId={taskId} sourceLog={sourceLog} activity={activity} step={source as TraceOperation} render={render} />}
          </ActivityRow>;
        })}
      </Trace>
      {!activity.details && (activity.operations?.length ?? 0) > localCount && <Button variant="outline" size="sm" onClick={() => setLocalCount(count => count + 50)}>Load more steps</Button>}
      {query.hasNextPage && !query.isError && <Button variant="outline" size="sm" pending={query.isFetchingNextPage} disabled={query.isFetching} onClick={() => void query.fetchNextPage({ cancelRefetch: false })}>Load more steps</Button>}
      {!steps.length && !query.isPending && !query.isError && <p className="text-sm">No additional steps. Other events are available in Execution records.</p>}
    </ActivityRow>
  </Trace>;
}

function TraceRead({ query, label }: { query: UseInfiniteQueryResult; label: string }) {
  const error = useReadError(query);
  if (query.isPaused) return <Status>Waiting for connection…</Status>;
  if (error) return <LoadError className="px-0" busy={query.isFetching}
    onRetry={() => void (query.isFetchNextPageError ? query.fetchNextPage({ cancelRefetch: false }) : query.refetch())}>
    Couldn’t load details.
  </LoadError>;
  return query.isPending ? <Status pending>{label}</Status> : null;
}

function StepDetails({ taskId, activityKey, step, revision, render }: { taskId: string; activityKey: number; step: TraceStep; revision: number; render: Props["render"] }) {
  const query = useTraceStepDetails(taskId, activityKey, step.key, revision);
  const items = new Map(query.data?.pages.flatMap(page => page.items).map(item => [item.key, item]));
  return <div className="min-w-0 text-foreground">
    <TraceRead query={query} label="Loading step details…" />
    {[...items.values()].map(row => <div key={row.key}>{render(row)}</div>)}
    {query.hasNextPage && !query.isError && <Button variant="outline" size="sm" pending={query.isFetchingNextPage} disabled={query.isFetching} onClick={() => void query.fetchNextPage({ cancelRefetch: false })}>Load more step details</Button>}
  </div>;
}

// Old snapshots/raw streams still use the same disclosure UI. Fetch only the
// selected operation's deferred members, never the entire Activity range.
function LocalStepDetails({ taskId, sourceLog, activity, step, render }: { taskId?: string; sourceLog: LogItem[]; activity: Activity; step: TraceOperation; render: Props["render"] }) {
  const members = sourceLog.filter(item => step.members.includes(item.key));
  const deferred = members.filter(item => item.kind !== "assistant_text" && item.detailsDeferred);
  const queries = useLegacyTraceDetails(taskId, deferred);
  const loaded = new Map<number, LogItem>(queries.flatMap(query => query.data ?? []).map(item => [item.key, item]));
  return <div className="min-w-0 text-foreground">
    {queries.some(query => query.isPaused) ? <Status>Waiting for connection…</Status>
      : queries.some(query => query.isPending) && <Status pending>Loading step details…</Status>}
    {members.filter(item => item.kind === "assistant_text" || !item.detailsDeferred || loaded.has(item.key)).map(item => <div key={item.key}>
      {render({ type: "message", key: item.key, endSeq: item.endSeq ?? item.key, revision: 0, item: loaded.get(item.key) ?? item })}
    </div>)}
    {queries.some(query => query.isError) && <LoadError className="px-0" busy={queries.some(query => query.isFetching)} onRetry={() => { for (const query of queries) if (query.isError) void query.refetch(); }}>Couldn’t load details.</LoadError>}
  </div>;
}
