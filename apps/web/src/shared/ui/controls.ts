import { cn } from "@/shared/lib/utils";
import { controlSize, controlState, elevation, motion, radius, spacing, typeStyle } from "./tokens/foundations";

// A compound field paints one frame. Its nested editable element owns the focus.
export const control = cn(motion.feedback, controlState.feedback, controlState.focus, controlState.invalid,
  "transition-[background-color,border-color,color,box-shadow] disabled:cursor-not-allowed");

export const fieldFrame = cn(radius.control,
  "min-w-0 border border-input bg-background text-foreground");
// Compact fields form a capsule. The same radius caps the corners as drafts grow.
export const floatingField = cn(radius.panel, elevation.raised, "border-border");
export const fieldText = cn(typeStyle.field, "min-w-0 placeholder:text-muted-foreground");
export const field = cn(fieldFrame, fieldText, control, spacing.inset, "w-full");
export const singleLineField = cn(field, controlSize.target, "py-1");

// Radix moves focus on mouse hover, even after keyboard navigation.
// Portals share the trigger's document. Record only changes inside these controls.
function menuInput(event: { currentTarget: HTMLElement; type: string; key?: string }) {
  if (event.key === "Escape") return;
  event.currentTarget.ownerDocument.documentElement.toggleAttribute("data-menu-pointer", event.type !== "keydown");
}

export const menuEvents = {
  onKeyDownCapture: menuInput, onPointerDownCapture: menuInput, onPointerMoveCapture: menuInput,
};

export const menuItem = cn(controlSize.row, radius.nested, typeStyle.detail,
  "relative flex cursor-default items-center py-(--pds-item-padding) select-none outline-none",
  "[:root[data-menu-pointer]_&]:data-[highlighted]:bg-accent [:root:not([data-menu-pointer])_&]:focus:inset-focus",
  "data-disabled:pointer-events-none data-disabled:opacity-40");

export const dialogBackdrop = "fixed inset-0 z-(--pds-layer-portal) bg-black/25 supports-backdrop-filter:backdrop-blur-[1px] pds-backdrop";
export const dialogPanel = cn(radius.panel, elevation.panel,
  "fixed top-[calc(var(--visual-top,0px)+var(--app-height,100dvh)/2)] left-1/2 z-(--pds-layer-portal) flex max-h-[calc(var(--app-height,100dvh)-2rem)] w-[calc(100%-2rem)] max-w-[400px] -translate-x-1/2 -translate-y-1/2 flex-col gap-3 bg-popover p-4 text-sm text-popover-foreground ring-1 ring-foreground/5 sm:p-6 dark:ring-foreground/10 pds-reveal");
