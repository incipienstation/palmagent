import { Feedback } from "@/shared/ui/patterns/Feedback";
import { RefreshCw } from "lucide-react";
import { Spinner } from "@/shared/ui/spinner";
import { type RefObject } from "react";
import type { ExecutionRecord } from "@palmagent/shared";
import { useUpdateState } from "@/update-state";
import { useExecutionRecords, useExecutionRecordContent } from "../model/useExecutionRecords";
import { Button, IconButton } from "@/shared/ui/button";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/shared/ui/sheet";
import { Activity as ActivityRow } from "@/design-system/product/Activity";
import { Trace } from "@/shared/ui/trace";

export function ExecutionRecords({ taskId, open, onOpenChange, trigger }: {
  taskId: string; open: boolean; onOpenChange: (open: boolean) => void; trigger: RefObject<HTMLButtonElement | null>;
}) {
  return <Sheet open={open} onOpenChange={onOpenChange} direction="right">
    <SheetContent side="right" returnFocus={trigger}>
      <Records taskId={taskId} />
    </SheetContent>
  </Sheet>;
}

function Records({ taskId }: { taskId: string }) {
  const [expanded, setExpanded] = useUpdateState(`execution-records:${taskId}:open`, () => new Set<number>());
  const query = useExecutionRecords(taskId);
  const records = new Map(query.data?.pages.flatMap(page => page.records).map(record => [record.key, record]));
  return <>
    <SheetHeader>
      <SheetTitle actions={<IconButton aria-label="Refresh records" title="Refresh records"
        pending={query.isFetching && !query.isFetchingNextPage} disabled={query.isFetching} onClick={() => void query.refetch()}>
        <RefreshCw />
      </IconButton>}>Execution records</SheetTitle>
      <SheetDescription>Recorded events, newest first.</SheetDescription>
    </SheetHeader>
    <SheetBody className="flex flex-col gap-3">
      {query.isPending && <Feedback state="pending">Loading execution records…</Feedback>}
      {query.isError && <Feedback state="error" retry={{ busy: query.isFetching, onRetry: () => void (query.isFetchNextPageError ? query.fetchNextPage({ cancelRefetch: false }) : query.refetch()) }}>Couldn’t load execution records.</Feedback>}
      {!query.isPending && !query.isError && !records.size && <Feedback state="notice">No execution records yet.</Feedback>}
      <Trace className="gap-0 divide-y">{[...records.values()].sort((a, b) => b.key - a.key).map(record => <ActivityRow key={record.key}
        kind="record" timestamp={record.ts} status={record.kind === "error" ? "error" : undefined}
        title={`#${record.key} · ${record.kind}`} label={`Record ${record.key}: ${record.kind}`} open={expanded.has(record.key)} onOpenChange={next => {
        setExpanded(previous => { const keys = new Set(previous); if (next) keys.add(record.key); else keys.delete(record.key); return keys; });
      }}>
        <RecordBody taskId={taskId} record={record} />
      </ActivityRow>)}</Trace>
      {query.hasNextPage && <Button variant="outline" disabled={query.isFetching} onClick={() => void query.fetchNextPage({ cancelRefetch: false })}>{query.isFetchingNextPage && <Spinner />}Load earlier records</Button>}
    </SheetBody>
  </>;
}

function RecordBody({ taskId, record }: { taskId: string; record: ExecutionRecord }) {
  const query = useExecutionRecordContent(taskId, record);
  const body = record.body ?? query.data?.pages.map(page => page.chunk).join("");
  return <>
    {body !== undefined && <pre className="min-w-0 whitespace-pre-wrap break-words font-mono text-xs text-foreground [overflow-wrap:anywhere]">{body}</pre>}
    {record.body === undefined && query.isPending && <Feedback state="pending">Loading record…</Feedback>}
    {query.isError && <Feedback state="error" retry={{ busy: query.isFetching, onRetry: () => void query.refetch() }}>Couldn’t load this record. Refresh records if it changed.</Feedback>}
    {query.hasNextPage && <Button variant="outline" size="sm" disabled={query.isFetching} onClick={() => void query.fetchNextPage({ cancelRefetch: false })}>{query.isFetchingNextPage && <Spinner />}Load more record content</Button>}
  </>;
}
