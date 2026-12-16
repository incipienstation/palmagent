import { controlState, motion, radius, spacing, typeStyle } from "@/design-system/tokens/foundations";
import * as React from "react";

import { cn } from "@/lib/utils";

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        radius.control, spacing.inset, typeStyle.body, motion.feedback, controlState.focus,
        controlState.feedback, controlState.invalid, "flex min-h-24 w-full resize-y border border-transparent bg-input/50 py-2 transition-[color,box-shadow] placeholder:text-muted-foreground disabled:cursor-not-allowed md:text-sm",
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
