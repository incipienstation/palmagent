import { WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Pending, Spinner } from "@/components/ui/spinner";

export function ConnectionFeedback({ offline }: { offline: boolean }) {
  return <span role="status" className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
    {offline ? <><WifiOff aria-hidden className="size-3 shrink-0" /><span className="truncate">Offline</span></> : <>
      <Spinner className="size-[1em]" />
      <span className="truncate @max-[20rem]/appbar:hidden">Reconnecting…</span>
      <span className="hidden truncate @max-[20rem]/appbar:block">Retrying…</span>
    </>}
  </span>;
}

export function UpdateStatus({ label, retry, waiting }: { label: string; retry?: () => void; waiting?: boolean }) {
  return <div role="status" aria-label="Palmagent update"
    className="flex min-w-0 flex-wrap items-center justify-center gap-x-2 px-3 text-xs text-muted-foreground">
    <span className="py-2 text-center wrap-anywhere">{waiting || retry ? label : <Pending>{label}</Pending>}</span>
    {retry && <Button variant="ghost" size="sm" shape="pill" onClick={retry}>Retry</Button>}
  </div>;
}
