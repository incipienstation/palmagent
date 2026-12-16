import { controlSize, controlState, motion, radius, typeStyle } from "@/design-system/tokens/foundations";
import * as React from "react";
import { cn } from "@/lib/utils";

// Compound input surface. Addons follow the control in the DOM; their alignment
// controls visual order without remounting the textarea when focus changes.
function InputGroup({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="input-group" role="group" className={cn(
    radius.control, motion.feedback, "flex min-w-0 flex-wrap items-center border border-transparent bg-input/50 transition-[color,box-shadow] has-[[data-slot=input-group-control]:focus-visible]:control-focus",
    className,
  )} {...props} />;
}

function InputGroupAddon({ align = "inline-start", className, ...props }: React.ComponentProps<"div"> & {
  align?: "inline-start" | "inline-end" | "block-start" | "block-end";
}) {
  return <div data-slot="input-group-addon" data-align={align} className={cn(
    "flex items-center",
    align === "inline-start" && "order-first",
    align === "inline-end" && "order-last",
    align === "block-start" && "order-first w-full",
    align === "block-end" && "order-last w-full",
    className,
  )} {...props} />;
}

const InputGroupInput = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, ...props }, ref) => <input ref={ref} data-slot="input-group-control" className={cn(
    controlSize.button, typeStyle.reading, controlState.feedback, "min-w-0 flex-1 border-0 bg-transparent text-foreground outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:appearance-none",
    className,
  )} {...props} />,
);
InputGroupInput.displayName = "InputGroupInput";

const InputGroupTextarea = React.forwardRef<HTMLTextAreaElement, React.ComponentProps<"textarea">>(
  ({ className, ...props }, ref) => <textarea ref={ref} data-slot="input-group-control" className={cn(
    typeStyle.reading, controlState.feedback, "min-w-0 flex-1 resize-none border-0 bg-transparent text-foreground outline-none placeholder:text-muted-foreground",
    className,
  )} {...props} />,
);
InputGroupTextarea.displayName = "InputGroupTextarea";

export { InputGroup, InputGroupAddon, InputGroupInput, InputGroupTextarea };
