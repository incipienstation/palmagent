import * as React from "react";

import { usePendingIndicator } from "./spinner";
import { cn } from "@/shared/lib/utils";

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  // Groups supply their own single announcement and delay.
  const named = !!props["aria-label"];
  const visible = usePendingIndicator(named);
  return (
    <div data-slot="skeleton" aria-hidden={!named || undefined} role={named ? "status" : undefined}
      className={cn("motion-safe:animate-pulse rounded-xl bg-(--pds-feedback-skeleton)", named && !visible && "bg-transparent", className)} {...props} />
  );
}

export { Skeleton };
