import { BackButton } from "@/design-system/patterns/BackButton";
import { HeaderActions, HeaderTitle, NavigationHeader } from "@/design-system/patterns/NavigationHeader";
import { Spinner } from "@/components/ui/spinner";
import { useSyncExternalStore, type ReactNode, type Ref } from "react";
import { ConnectionFeedback } from "@/design-system/product/ConnectionFeedback";
import { cn } from "@/lib/utils";
import type { ConnState } from "../hooks/useInbox";
import { goBack } from "../router";
import { useUpdateFeedback } from "./update-feedback-context";

function subscribeNetwork(change: () => void) {
  window.addEventListener("online", change);
  window.addEventListener("offline", change);
  return () => {
    window.removeEventListener("online", change);
    window.removeEventListener("offline", change);
  };
}

export function useOffline() {
  return useSyncExternalStore(subscribeNetwork, () => !navigator.onLine, () => false);
}

export function AppBar({
  title,
  back,
  backRef,
  titleRef,
  backLabel = "Back",
  onBack,
  conn,
  conversation,
  showDesktopTitle,
  subtitle,
  compactHeader,
  notice,
  children,
}: {
  title: string;
  back?: boolean;
  backRef?: Ref<HTMLButtonElement>;
  titleRef?: Ref<HTMLHeadingElement>;
  backLabel?: string;
  onBack?: () => void;
  /** Show a connection notice when the stream is reconnecting. */
  conn?: ConnState;
  /** Minimal navigation and task actions over a scrolling conversation. */
  conversation?: boolean;
  showDesktopTitle?: boolean;
  subtitle?: ReactNode;
  /** Let the header action replace the visible title on narrow views. */
  compactHeader?: boolean;
  notice?: ReactNode;
  children?: ReactNode;
}) {
  const offline = useOffline();
  const updating = useUpdateFeedback();
  const connection = conn && !updating && (offline || conn === "reconnecting");
  return <NavigationHeader floating={!compactHeader} className="@container/appbar">
    <div className={cn("flex w-full min-w-0 items-center", back || conversation ? "gap-2" : "gap-1",
      conversation && "@max-[22rem]/appbar:gap-1")}>
      {(conversation || back) && <BackButton ref={backRef} className={conversation ? "md:hidden" : undefined}
        onClick={onBack ?? (() => goBack())} aria-label={backLabel} />}
      {compactHeader ? <h1 className="sr-only">{title}</h1> :
        <HeaderTitle className={cn("@max-[20rem]/appbar:px-2",
          conversation && !showDesktopTitle && "md:sr-only")}>
          <h1 ref={titleRef} tabIndex={titleRef ? -1 : undefined} title={title} className={cn("line-clamp-2 wrap-anywhere font-semibold leading-tight text-strong",
            conversation ? "text-sm line-clamp-1" : "text-base @max-[20rem]/appbar:text-sm")}>{title}</h1>
          {connection ? <ConnectionFeedback offline={offline} />
            : subtitle && <div className={cn("flex min-w-0 items-center gap-1 text-xs text-muted-foreground", conversation && "@max-[21rem]/appbar:sr-only")}>
              {typeof subtitle === "string" ? <span className="truncate" title={subtitle}>{subtitle}</span> : subtitle}
            </div>}
        </HeaderTitle>}
      {children && <HeaderActions className={compactHeader ? "min-w-0 flex-1" : "ml-auto"}>{children}</HeaderActions>}
    </div>
    {compactHeader && connection && <span className="sr-only"><ConnectionFeedback offline={offline} /></span>}
    {notice && <div className="pds-navigation-control mt-2 w-fit rounded-full border px-3 py-1 text-xs">{notice}</div>}
  </NavigationHeader>;
}

export function ReconnectStatus({ conn, visuallyHidden, className }: { conn: ConnState; visuallyHidden?: boolean; className?: string }) {
  const updating = useUpdateFeedback();
  if (updating || conn !== "reconnecting") return null;
  if (visuallyHidden) return <span role="status" title="Reconnecting…" className="sr-only">Reconnecting…</span>;
  return (
    <span role="status" title="Reconnecting…" className={cn("inline-flex shrink-0 items-center gap-1 text-xs font-medium text-warning", className)}>
      <Spinner className="size-3" />
      Reconnecting…
    </span>
  );
}

// SSE connection indicator. Kept as a labeled pill for the Settings sheet's
// Connection row (and any screen that still wants the textual form).
export function ConnPill({ conn, compact }: { conn: ConnState; compact?: boolean }) {
  const label =
    conn === "open" ? "live" : conn === "connecting" ? "connecting…" : "reconnecting…";
  return (
    <span className="inline-flex items-center gap-1.5 text-xs whitespace-nowrap text-muted-foreground">
      {conn === "connecting" ? <Spinner className="size-3" /> : <span
        className={cn(
          "size-2 rounded-full",
          conn === "open" ? "bg-connected" : conn === "reconnecting" ? "motion-safe:animate-pulse bg-warning" : "bg-faint",
        )}
      />}
      <span className={compact && conn === "connecting" ? "sr-only" : undefined}>{label}</span>
    </span>
  );
}
