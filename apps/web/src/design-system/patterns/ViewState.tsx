import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { Status } from "./Feedback";

export { LoadError, Status } from "./Feedback";

function LoadingRows({ label }: { label: string }) {
  return <section aria-label={label} aria-busy="true">
    <Status className="px-2 py-1">{label}…</Status>
    <div aria-hidden>{["w-1/2", "w-1/3", "w-2/5"].map(width =>
      <div key={width} className="flex min-h-14 items-center gap-3 px-2">
        <Skeleton className={`h-4 ${width}`} /><Skeleton className="ml-auto h-3 w-10" />
      </div>)}</div>
  </section>;
}

// Render beside the rows. A failed refresh can coexist with usable data. Only
// show an empty or filtered state once the request has settled successfully.
export function ListState({ hasRows, loading, label, error, empty, compact }: {
  hasRows: boolean; loading: boolean; label: string; error?: ReactNode; empty?: ReactNode; compact?: boolean;
}) {
  if (error) return error;
  if (hasRows) return null;
  if (loading) return compact ? <Status pending>{label}…</Status> : <LoadingRows label={label} />;
  return empty;
}
