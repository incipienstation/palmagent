import type { ComponentProps } from "react";
import { cn } from "@/shared/lib/utils";
import { spacing } from "./tokens/foundations";

// Place actions after the scrollable body. The primary action comes last in
// the DOM and stays above secondary actions when the controls stack.
export function OverlayActions({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("flex shrink-0 flex-col-reverse sm:flex-row sm:flex-wrap sm:justify-end",
    "[&>button[data-size=default]]:min-h-(--pds-control-large) [&>button[data-size=default]]:rounded-full sm:[&>button[data-size=default]]:min-w-20",
    spacing.compact, className)} {...props} />;
}
