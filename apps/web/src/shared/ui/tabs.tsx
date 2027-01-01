import { controlSize, controlState, motion, radius, spacing, typeStyle } from "@/shared/ui/tokens/foundations";
import * as React from "react";
import { Tabs as TabsPrimitive } from "radix-ui";

import { cn } from "@/shared/lib/utils";

// Radix Tabs switch sections within a view. AppNavigation owns route changes.
function Tabs({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return <TabsPrimitive.Root data-slot="tabs" className={cn("flex flex-col gap-2", className)} {...props} />;
}

function TabsList({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      className={cn(
        "nested-surface", spacing.related, "inline-flex w-full items-center justify-center bg-muted text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        controlSize.target, controlState.feedback, controlState.inset, motion.feedback, radius.nested, spacing.inset, typeStyle.control,
        "inline-flex flex-1 items-center justify-center gap-1.5 py-1.5 whitespace-nowrap transition-colors data-[state=active]:font-semibold disabled:pointer-events-none data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-(--pds-elevation-raised)",
        className,
      )}
      {...props}
    />
  );
}

function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn("flex-1 outline-none", className)}
      {...props}
    />
  );
}

export { Tabs, TabsList, TabsTrigger, TabsContent };
