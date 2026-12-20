import { BackButton } from "@/design-system/patterns/BackButton";
import { HeaderActions, HeaderTitle, NavigationHeader } from "@/design-system/patterns/NavigationHeader";
import { Spinner } from "@/components/ui/spinner";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { ConnState } from "../hooks/useInbox";
import { goBack } from "../router";
import { useUpdateFeedback } from "./update-feedback-context";

export function AppBar({
  title,
  back,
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
  return <NavigationHeader floating={!compactHeader} className="@container/appbar">
    <div className={cn("flex w-full min-w-0 items-center", back || conversation ? "gap-2" : "gap-1",
      conversation && "pds-conversation-bar @max-[18rem]/appbar:flex-wrap")}>
      {(conversation || back) && <BackButton className={conversation ? "md:hidden" : undefined}
        onClick={onBack ?? (() => goBack())} aria-label={backLabel} />}
      {compactHeader ? <h1 className="sr-only">{title}</h1> :
        <HeaderTitle className={cn("@max-[20rem]/appbar:px-2",
          conversation && "pds-conversation-title @max-[18rem]/appbar:order-last @max-[18rem]/appbar:basis-full",
          conversation && !showDesktopTitle && "md:sr-only")}>
          <h1 title={title} className={cn("line-clamp-2 wrap-anywhere font-semibold leading-tight text-strong",
            conversation ? "text-sm @max-[18rem]/appbar:line-clamp-1 @[21rem]/appbar:line-clamp-1" : "text-base @max-[20rem]/appbar:text-sm")}>{title}</h1>
          {subtitle && <div className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground @max-[21rem]/appbar:sr-only">{subtitle}</div>}
        </HeaderTitle>}
      {children && <HeaderActions className={compactHeader ? "min-w-0 flex-1" : "ml-auto"}>{children}</HeaderActions>}
    </div>
    {conn && <ReconnectStatus conn={conn} visuallyHidden={compactHeader} className="pds-navigation-control mt-2 rounded-full border px-3 py-1" />}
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
