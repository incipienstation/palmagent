import { observeInset } from "@/hooks/useFloatingDock";
import { Spinner } from "@/components/ui/spinner";
import type { ReactNode } from "react";
import { ChevronLeft } from "lucide-react";

import { IconButton } from "@/components/ui/button";
import { radius, typeStyle } from "@/design-system/tokens/foundations";
import { cn } from "@/lib/utils";
import type { ConnState } from "../hooks/useInbox";
import { goBack } from "../router";
import { useUpdateFeedback } from "./update-feedback-context";

// Standard focused views preserve Back; conversations use a compact floating toolbar.
function HeaderActions({ children, className }: { children: ReactNode; className?: string }) {
  return <div role="group" aria-label="Header actions" className={cn(radius.pill,
    "pointer-events-auto relative z-10 inline-flex items-center empty:hidden border border-border bg-background/95 backdrop-blur-md [&_button]:touch-pan-y",
    className)}>{children}</div>;
}

// Share the actual floating height with the transcript, including safe area
// and text scaling. A hidden conversation keeps its last measured inset.
function measureHeader(header: HTMLElement | null) {
  if (header) return observeInset(header, "--pds-header-height");
}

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
  className,
  children,
}: {
  title: string;
  back?: boolean;
  backLabel?: string;
  onBack?: () => void;
  /** When provided, a small live-state dot renders beside the title. */
  conn?: ConnState;
  /** Minimal navigation and task actions over a scrolling conversation. */
  conversation?: boolean;
  showDesktopTitle?: boolean;
  subtitle?: ReactNode;
  /** Let the header action replace the visible title on narrow views. */
  compactHeader?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  const floatingButton = "pointer-events-auto relative z-10 touch-pan-y border-border bg-background/95 backdrop-blur-md";
  return (
    <header ref={conversation ? measureHeader : undefined}
      className={cn("sticky top-0 shrink-0 z-(--pds-layer-sticky) flex items-center gap-2 px-3 pt-[calc(10px+var(--safe-top))] pb-2.5", conversation ? "isolate pointer-events-none flex-col" : "bg-background/95 backdrop-blur-md md:px-4 before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:h-[var(--safe-top)] before:bg-background before:content-['']", className)}
      style={conversation ? { marginBottom: "calc(-1 * var(--pds-header-height))" } : undefined}
    >
      {conversation && <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 z-0 h-[calc(100%+2rem)] bg-linear-to-b from-background/70 via-background/35 to-transparent" />}
      {conversation ? <>
        <div className="@container/appbar flex w-full min-w-0 items-center gap-2">
          <IconButton className={cn(floatingButton, "md:hidden")} onClick={onBack ?? goBack} aria-label={backLabel}><ChevronLeft /></IconButton>
          <div className={cn("relative z-10 flex min-h-11 min-w-0 max-w-fit flex-col justify-center rounded-full border border-border bg-background/95 px-3 backdrop-blur-md",
            !showDesktopTitle && "md:sr-only")}>
            <h1 className="line-clamp-2 wrap-anywhere text-sm font-semibold leading-tight text-strong @[21rem]/appbar:line-clamp-1">{title}</h1>
            {subtitle && <div className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground @max-[21rem]/appbar:sr-only">{subtitle}</div>}
          </div>
          {children && <HeaderActions className="ml-auto shrink-0">{children}</HeaderActions>}
        </div>
        {conn && <ReconnectStatus conn={conn} className="relative self-start rounded-full bg-background px-3 py-1 shadow-xs" />}
      </> : compactHeader ? <>
        {back && <IconButton className={floatingButton} onClick={onBack ?? (() => goBack())} aria-label={backLabel}><ChevronLeft /></IconButton>}
        <h1 className="sr-only">{title}</h1>
        {children && <HeaderActions className="min-w-0 flex-1">{children}</HeaderActions>}
        {conn && <ReconnectStatus conn={conn} visuallyHidden />}
      </> : <>
        {back && (
          <IconButton className="-ml-1.5" onClick={onBack ?? (() => goBack())} aria-label={backLabel}>
            <ChevronLeft />
          </IconButton>
        )}
        <h1 className={cn(typeStyle.title, "flex min-w-0 flex-1 flex-wrap items-center gap-x-2 truncate text-strong")}>
          <span className="min-w-0 truncate">{title}</span>
          {conn && <ReconnectStatus conn={conn} />}
        </h1>
        {back && children ? (
          <HeaderActions className="-my-px shrink-0">{children}</HeaderActions>
        ) : children}
      </>}
    </header>
  );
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
