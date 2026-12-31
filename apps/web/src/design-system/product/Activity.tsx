import type { ReactNode } from "react";
import { Brain, FileText, Wrench } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { TraceDescription, TraceLine, TraceIcon, TraceTitle, TraceCollapsible, TraceCollapsibleTrigger, TraceCollapsibleContent } from "@/components/ui/trace";

// Render details only while open. The caller owns loading, pagination and
// remembered expansion so closing a step never discards the conversation.
export function Activity({ kind, title, label, summary, status, step, timestamp, open, onOpenChange, children }: {
  kind: "tool" | "reasoning" | "record"; title: string; label?: string; summary?: string;
  status?: "running" | "error" | "pending"; step?: number; timestamp?: number;
  open: boolean; onOpenChange(open: boolean): void; children: ReactNode;
}) {
  const Icon = status === "running" ? Spinner : kind === "tool" ? Wrench : kind === "reasoning" ? Brain : FileText;
  const time = timestamp !== undefined && Number.isFinite(timestamp) ? new Date(timestamp) : null;
  return <TraceCollapsible open={open} onOpenChange={onOpenChange}>
    <TraceCollapsibleTrigger row={!!time} data-trace-step={step} title={summary ?? title} aria-label={label ?? title}>
      <TraceLine status={status} className="gap-1.5">
        <TraceIcon className="size-3.5"><Icon className="size-3.5" /></TraceIcon>
        <TraceTitle className={open || time ? "whitespace-normal wrap-anywhere font-medium text-foreground" : "font-medium"}>{title}</TraceTitle>
      </TraceLine>
      {time && <TraceDescription className="ml-auto text-xs text-muted-foreground">
        <time dateTime={time.toISOString()} title={time.toLocaleString()}>{time.toLocaleTimeString()}</time>
      </TraceDescription>}
      {summary && summary !== title && <span className="sr-only">{summary}</span>}
    </TraceCollapsibleTrigger>
    <TraceCollapsibleContent>{open && children}</TraceCollapsibleContent>
  </TraceCollapsible>;
}
