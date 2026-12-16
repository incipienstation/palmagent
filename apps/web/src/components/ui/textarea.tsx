import { controlState, radius } from "@/design-system/tokens/foundations";
import * as React from "react";

import { cn } from "@/lib/utils";

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        radius.control, controlState.feedback, controlState.invalid, "flex min-h-24 w-full resize-y border border-transparent bg-input/50 px-2.5 py-2 text-base transition-[color,box-shadow] duration-(--pds-duration-feedback) outline-none placeholder:text-muted-foreground focus-visible:control-focus disabled:cursor-not-allowed md:text-sm",
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
