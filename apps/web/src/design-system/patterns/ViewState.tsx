import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { usePendingIndicator } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { feedbackTiming } from "../tokens/scales";
import { Feedback, type Retry } from "./Feedback";

type ReadState = {
  hasRows: boolean;
  loaded: boolean;
  pending: boolean;
  filtered?: boolean;
  error?: string;
};

// A successful empty response is also a snapshot. A filter can hide all its rows.
export function viewPhase({ hasRows, loaded, pending, filtered, error }: ReadState) {
  if (error) return loaded ? "refresh-error" : "error";
  if (!loaded) return "loading";
  if (pending) return "refreshing";
  if (hasRows) return "ready";
  return filtered ? "no-results" : "empty";
}

function LoadingRows({ label, compact }: { label: string; compact?: boolean }) {
  const visible = usePendingIndicator(true);
  return <>
    <span role="status" className="sr-only">{label}</span>
    {visible && <div aria-busy="true" aria-hidden>{["w-1/2", "w-1/3", "w-2/5"].map(width =>
      <div key={width} className={cn("flex items-center gap-3 px-3", compact ? "min-h-10" : "min-h-14")}>
        <Skeleton className={cn("h-3", width)} />{!compact && <Skeleton className="ml-auto h-2.5 w-10" />}
      </div>)}</div>}
  </>;
}

function RefreshMark({ pending, label }: { pending: boolean; label: string }) {
  const visible = usePendingIndicator(pending, feedbackTiming.minimum);
  if (!visible) return null;
  return <div className="pointer-events-none relative h-0">
    {pending && <span role="status" className="sr-only">{label}</span>}
    <div aria-hidden className="absolute inset-x-3 top-0 h-0.5 rounded-full bg-(--pds-feedback-progress)/40 motion-safe:animate-pulse" />
  </div>;
}

// Render alongside the data. The list, its scrollport and editors keep their identity.
export function ViewState(props: ReadState & {
  label: string; compact?: boolean; retry?: Retry; errorTitle?: string;
  refreshLabel?: string; empty?: ReactNode; noResults?: ReactNode; className?: string;
}) {
  const { label, compact, empty, noResults, retry, error, errorTitle, refreshLabel, className } = props;
  const phase = viewPhase(props);
  switch (phase) {
    case "error":
    case "refresh-error":
      return <Feedback state="error" title={errorTitle} blocking={!compact && phase === "error"}
        retry={retry} className={className}>{error}</Feedback>;
    case "loading": return <LoadingRows label={label} compact={compact} />;
    case "empty": return empty;
    case "no-results": return noResults ?? empty;
    default: return <>
      {refreshLabel && <RefreshMark pending={phase === "refreshing"} label={refreshLabel} />}
      {!props.hasRows && (props.filtered ? noResults ?? empty : empty)}
    </>;
  }
}
