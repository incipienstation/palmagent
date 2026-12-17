import type { ReactNode } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Pending } from "@/components/ui/spinner";
import { Text } from "../primitives/layout";

export function LoadError({ children, onRetry, busy, label = "Retry", pendingLabel, className }: {
  children: ReactNode; onRetry(): void; busy: boolean; label?: string; pendingLabel?: string; className?: string;
}) {
  return <Alert variant="destructive" className={className} aria-busy={busy}>
    <p>{children}</p>
    {busy && pendingLabel && <Status pending>{pendingLabel}</Status>}
    <Button type="button" variant="outline" className="h-auto min-h-(--pds-control-height) whitespace-normal" disabled={busy} onClick={onRetry}>
      {busy && !pendingLabel ? <Pending>{label}</Pending> : label}
    </Button>
  </Alert>;
}

export function Status({ children, pending, className }: { children: ReactNode; pending?: boolean; className?: string }) {
  return <Text asChild variant="detail" tone="muted" className={className}>
    <p role="status">{pending ? <Pending>{children}</Pending> : children}</p>
  </Text>;
}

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
