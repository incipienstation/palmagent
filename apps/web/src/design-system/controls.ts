import { cn } from "@/lib/utils";
import { controlSize, controlState, motion, radius, spacing, typeStyle } from "./tokens/foundations";

// A compound field paints one frame. Its nested editable element owns the focus.
export const control = cn(motion.feedback, controlState.feedback, controlState.focus, controlState.invalid,
  "transition-[background-color,border-color,color,box-shadow] disabled:cursor-not-allowed");

export const fieldFrame = cn(radius.control,
  "min-w-0 border border-input bg-background text-foreground");
export const fieldText = cn(typeStyle.field, "min-w-0 placeholder:text-muted-foreground");
export const field = cn(fieldFrame, fieldText, control, spacing.inset, "w-full");
export const singleLineField = cn(field, controlSize.target, "py-1");

export const preferenceRow = cn(typeStyle.reading, radius.row,
  "relative min-w-0 px-px hover:bg-foreground/5 data-[disabled=true]:hover:bg-transparent");
