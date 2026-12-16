import { controlSize, controlState, motion, radius, spacing, typeStyle } from "@/design-system/tokens/foundations";
import * as React from "react";

import { cn } from "@/lib/utils";

const Input = React.forwardRef<HTMLInputElement, React.ComponentPropsWithoutRef<"input">>(function Input({ className, type, ...props }, ref) {
  return (
    <input
      ref={ref}
      type={type}
      data-slot="input"
      className={cn(
        controlSize.button, radius.control, spacing.inset, typeStyle.body, motion.feedback, controlState.focus,
        controlState.feedback, controlState.invalid, "w-full min-w-0 border border-transparent bg-input/50 py-1 transition-[color,box-shadow] file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed md:text-sm",
        className,
      )}
      {...props}
    />
  );
});

export { Input };
