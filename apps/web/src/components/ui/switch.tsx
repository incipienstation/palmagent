import { controlState, elevation, motion, radius } from "@/design-system/tokens/foundations";
import * as React from "react";
import { Switch as SwitchPrimitive } from "radix-ui";

import { cn } from "@/lib/utils";

function Switch({ className, ...props }: React.ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        controlState.feedback, controlState.focus, motion.feedback, radius.pill, "peer inline-flex h-6 w-10 shrink-0 cursor-pointer items-center p-0.5 transition-colors disabled:cursor-not-allowed data-[state=checked]:bg-primary data-[state=unchecked]:bg-switch-off",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className={cn(motion.slide, radius.pill, elevation.raised,
          "pointer-events-none block size-5 bg-switch-thumb data-[state=checked]:bg-primary-foreground transition-transform data-[state=checked]:translate-x-4")}
      />
    </SwitchPrimitive.Root>
  );
}

export { Switch };
