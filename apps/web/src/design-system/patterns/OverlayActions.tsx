import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";
import { spacing } from "../tokens/foundations";

// Place actions after the scrollable body. The primary action comes last in
// the DOM and stays above secondary actions when the controls stack.
export function OverlayActions({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("flex shrink-0 flex-col-reverse sm:flex-row sm:flex-wrap sm:justify-end", spacing.compact, className)} {...props} />;
}
