import { field, floatingField } from "@/design-system/controls";
import { controlSize } from "@/design-system/tokens/foundations";
import * as React from "react";

import { cn } from "@/lib/utils";

function Textarea({ className, variant = "default", ...props }: React.ComponentProps<"textarea"> & {
  variant?: "default" | "reply";
}) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        field, "flex", variant === "reply"
          ? cn(controlSize.target, floatingField, "field-sizing-content max-h-28 resize-none px-4 py-1.5")
          : "min-h-24 resize-y py-2",
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
