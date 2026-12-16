import type { ComponentProps } from "react";
import { Switch as SwitchPrimitive } from "radix-ui";
import { control } from "@/design-system/controls";
import { elevation, motion, radius } from "@/design-system/tokens/foundations";
import { cn } from "@/lib/utils";

function Switch({ className, ...props }: ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(control, radius.pill,
        "group/switch peer relative inline-flex shrink-0 cursor-pointer items-center justify-center any-pointer-coarse:size-(--pds-touch)",
        className)}
      {...props}
    >
      <span data-slot="switch-track" className={cn(motion.feedback, radius.pill,
        "pointer-events-none flex h-6 w-10 items-center bg-switch-off p-0.5 transition-colors group-data-[state=checked]/switch:bg-primary")}>
        <SwitchPrimitive.Thumb
          data-slot="switch-thumb"
          className={cn(motion.slide, radius.pill, elevation.raised,
            "block size-5 bg-switch-thumb transition-transform data-[state=checked]:translate-x-4 data-[state=checked]:bg-primary-foreground rtl:data-[state=checked]:-translate-x-4")}
        />
      </span>
    </SwitchPrimitive.Root>
  );
}

export { Switch };
