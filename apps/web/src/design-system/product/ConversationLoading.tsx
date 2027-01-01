import { Skeleton } from "@/shared/ui/skeleton";

// Initial history has no messages to preserve. Keep its placeholder and single
// accessible announcement together; pagination keeps the existing transcript.
export function ConversationLoading({ compact = false }: { compact?: boolean }) {
  return <div role="status" aria-label="Loading conversation" className="pb-6">
    <span className="sr-only">Loading conversation…</span>
    <div aria-hidden="true" className="flex flex-col gap-6 [&_[data-slot=skeleton]]:motion-reduce:animate-none">
      <Skeleton className={compact ? "ml-auto h-11 w-1/2 max-w-64 rounded-(--pds-radius-message)" : "ml-auto h-14 w-2/3 max-w-sm rounded-(--pds-radius-message)"} />
      <div className="flex flex-col gap-3">
        {!compact && <Skeleton className="h-3.5 rounded-full w-5/6" />}
        <Skeleton className="h-3.5 rounded-full w-full" />
        <Skeleton className="h-3.5 rounded-full w-2/3" />
      </div>
      {!compact && <><Skeleton className="ml-auto h-12 w-1/2 max-w-xs rounded-(--pds-radius-message)" />
      <div className="flex flex-col gap-3">
        <Skeleton className="h-3.5 rounded-full w-full" />
        <Skeleton className="h-3.5 rounded-full w-3/4" />
      </div></>}
    </div>
  </div>;
}
