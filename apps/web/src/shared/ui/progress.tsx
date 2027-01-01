import { motion } from "@/shared/ui/tokens/foundations";
import * as React from "react";
import { Progress as ProgressPrimitive } from "radix-ui";

import { cn } from "@/shared/lib/utils";

function Progress({
  className,
  low,
  value,
  max = 100,
  ...props
}: Omit<React.ComponentProps<typeof ProgressPrimitive.Root>, "value"> & { value: number; low?: boolean }) {
  const total = max > 0 && Number.isFinite(max) ? max : 100;
  const completed = Number.isFinite(value) ? Math.min(total, Math.max(0, value)) : 0;
  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      value={completed}
      max={total}
      className={cn(
        "relative h-2 w-full overflow-hidden rounded-full bg-(--pds-feedback-track)",
        className,
      )}
      {...props}
    >
      <ProgressPrimitive.Indicator
        data-slot="progress-indicator"
        className={cn(motion.indicator, "h-full w-full rounded-full transition-transform", low ? "bg-destructive" : "bg-(--pds-feedback-progress)")}
        style={{ transform: `translateX(-${100 - 100 * completed / total}%)` }}
      />
    </ProgressPrimitive.Root>
  );
}

export { Progress };
