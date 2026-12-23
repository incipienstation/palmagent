import type { ReactNode } from "react";
import { Brain, FileText, Wrench } from "lucide-react";
import { Spinner } from "@/components/ui/spinner";
import { TraceLine, TraceIcon, TraceTitle, TraceCollapsible, TraceCollapsibleTrigger, TraceCollapsibleContent } from "@/components/ui/trace";

// Render details only while open. The caller owns loading, pagination and
// remembered expansion so closing a step never discards the conversation.
export function Activity({ kind, title, label, summary, status, step, open, onOpenChange, children }: {
  kind: "tool" | "reasoning" | "record"; title: string; label?: string; summary?: string;
  status?: "running" | "error" | "pending"; step?: number;
  open: boolean; onOpenChange(open: boolean): void; children: ReactNode;
}) {
  const Icon = status === "running" ? Spinner : kind === "tool" ? Wrench : kind === "reasoning" ? Brain : FileText;
  return <TraceCollapsible open={open} onOpenChange={onOpenChange}>
    <TraceCollapsibleTrigger data-trace-step={step} title={summary ?? title} aria-label={label ?? title}>
      <TraceLine status={status} className="gap-1.5">
        <TraceIcon className="size-3.5"><Icon className="size-3.5" /></TraceIcon><TraceTitle className={open ? "whitespace-normal wrap-anywhere font-medium text-foreground" : "font-medium"}>{title}</TraceTitle>
      </TraceLine>
      {summary && summary !== title && <span className="sr-only">{summary}</span>}
    </TraceCollapsibleTrigger>
    <TraceCollapsibleContent>{open && children}</TraceCollapsibleContent>
  </TraceCollapsible>;
}
