import * as React from "react";
import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui";

import { cn } from "@/lib/utils";
import { controlSize, controlState, elevation, motion, radius, spacing, typeStyle } from "@/design-system/tokens/foundations";

// Keep existing enum pickers segmented; settings opt into the shadcn outline style.
type GroupVariant = "segmented" | "pills" | "outline" | "floating" | "inline";
const ToggleGroupVariant = React.createContext<GroupVariant>("segmented");
function ToggleGroup({
  className,
  children,
  variant = "segmented",
  ...props
}: React.ComponentProps<typeof ToggleGroupPrimitive.Root> & { variant?: GroupVariant }) {
  return (
    <ToggleGroupPrimitive.Root
      data-slot="toggle-group"
      data-variant={variant}
      className={cn("flex items-stretch", {
        segmented: cn(radius.control, "w-full overflow-hidden border border-input"),
        pills: "w-full flex-wrap gap-2",
        outline: cn(radius.control, "w-fit"),
        inline: cn(radius.pill, "w-fit shrink-0 bg-muted px-1"),
        floating: cn(radius.pill, elevation.raised, "w-fit border bg-background/95 p-0.5 backdrop-blur-md"),
      }[variant], className)}
      {...props}
    >
      <ToggleGroupVariant.Provider value={variant}>{children}</ToggleGroupVariant.Provider>
    </ToggleGroupPrimitive.Root>
  );
}

function ToggleGroupItem({
  className,
  variant,
  children,
  ...props
}: React.ComponentProps<typeof ToggleGroupPrimitive.Item> & { variant?: "segmented" | "list" | "pill" | "outline" }) {
  const groupVariant = React.useContext(ToggleGroupVariant);
  const itemVariant = variant ?? (groupVariant === "pills" ? "segmented" : groupVariant);
  return (
    <ToggleGroupPrimitive.Item
      data-slot="toggle-group-item"
      data-variant={itemVariant}
      className={cn(
        controlSize.button, typeStyle.control,
        controlState.feedback, controlState.inset, motion.feedback, "flex items-center justify-center transition-colors data-[state=on]:font-semibold disabled:pointer-events-none",
        itemVariant === "inline"
          ? "min-h-(--pds-touch) min-w-(--pds-touch) rounded-full border-y-4 border-transparent bg-clip-padding px-1.5 text-muted-foreground min-[360px]:px-2.5 hover:text-foreground data-[state=on]:bg-background data-[state=on]:text-strong"
          : itemVariant === "floating"
            ? "min-w-16 rounded-full px-3 text-muted-foreground hover:text-foreground data-[state=on]:bg-accent data-[state=on]:text-accent-foreground"
            : itemVariant === "outline"
              ? "relative min-w-11 shrink-0 border border-l-0 first:border-l border-input bg-transparent px-3 whitespace-nowrap text-muted-foreground first:rounded-l-(--pds-radius-control) last:rounded-r-(--pds-radius-control) hover:bg-muted hover:text-foreground focus-visible:z-10 data-[state=on]:bg-muted data-[state=on]:text-foreground [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0"
              : "flex-1 border-l border-input bg-background px-1.5 text-muted-foreground first:border-l-0 data-[state=on]:bg-accent data-[state=on]:text-accent-foreground",
        itemVariant === "pill" && "flex-none rounded-full border px-3 first:border-l",
        itemVariant === "list" && cn(controlSize.row, spacing.row, typeStyle.body, "h-auto flex-none justify-between border-t border-l-0 px-4 py-3 text-left first:border-t-0"),
        className,
      )}
      {...props}
    >
      {children}
    </ToggleGroupPrimitive.Item>
  );
}

const DRAG_THRESHOLD_PX = 6;

function SlidingToggleGroup<T extends string>({
  options,
  value,
  onValueChange,
  disabled,
  className,
  ...props
}: Omit<React.ComponentProps<typeof ToggleGroupPrimitive.Root>, "type" | "value" | "defaultValue" | "onValueChange" | "children"> & {
  options: readonly { value: T; label: React.ReactNode }[];
  value: T;
  onValueChange: (value: T) => void;
}) {
  const rootRef = React.useRef<HTMLDivElement>(null);
  const activeIndex = Math.max(0, options.findIndex(option => option.value === value));
  const [dragIndex, setDragIndex] = React.useState<number | null>(null);
  const dragRef = React.useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startIndex: number;
    innerLeft: number;
    slotWidth: number;
    fromActive: boolean;
    active: boolean;
    aborted: boolean;
    currentIndex: number;
  } | null>(null);
  const suppressClickRef = React.useRef(false);
  const suppressTimerRef = React.useRef<number | undefined>(undefined);

  React.useEffect(() => {
    if (!disabled) return;
    dragRef.current = null;
    setDragIndex(null);
  }, [disabled]);

  React.useEffect(() => () => window.clearTimeout(suppressTimerRef.current), []);

  const count = options.length;
  const thumbIndex = dragIndex ?? activeIndex;
  const visualIndex = dragIndex !== null ? Math.round(dragIndex) : activeIndex;

  function endDrag(commit: boolean, target?: HTMLElement, pointerId?: number) {
    const drag = dragRef.current;
    dragRef.current = null;
    setDragIndex(null);
    if (!drag?.active) return;
    if (target && pointerId !== undefined) {
      try { target.releasePointerCapture(pointerId); } catch { /* synthetic pointer events */ }
    }
    suppressClickRef.current = true;
    window.clearTimeout(suppressTimerRef.current);
    suppressTimerRef.current = window.setTimeout(() => { suppressClickRef.current = false; }, 0);
    if (!commit) return;
    const next = options[Math.round(drag.currentIndex)];
    if (next && next.value !== value) onValueChange(next.value);
  }

  return (
    <ToggleGroupPrimitive.Root
      ref={rootRef}
      type="single"
      data-slot="toggle-group"
      data-variant="sliding"
      data-dragging={dragIndex !== null ? "true" : undefined}
      value={value}
      disabled={disabled}
      onValueChange={next => {
        if (next && options.some(option => option.value === next)) onValueChange(next as T);
      }}
      onClickCapture={event => {
        if (suppressClickRef.current) {
          suppressClickRef.current = false;
          window.clearTimeout(suppressTimerRef.current);
          event.preventDefault();
          event.stopPropagation();
        }
      }}
      onPointerDown={event => {
        if (disabled || count < 2 || (event.pointerType === "mouse" && event.button !== 0)) return;
        const root = rootRef.current;
        if (!root) return;
        const rect = root.getBoundingClientRect();
        const style = getComputedStyle(root);
        const padLeft = parseFloat(style.paddingLeft) || 0;
        const padRight = parseFloat(style.paddingRight) || 0;
        const innerWidth = rect.width - padLeft - padRight;
        if (innerWidth <= 0) return;
        const slotWidth = innerWidth / count;
        const innerLeft = rect.left + padLeft;
        const pressedSlot = Math.max(0, Math.min(count - 1, Math.floor((event.clientX - innerLeft) / slotWidth)));
        dragRef.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          startIndex: activeIndex,
          innerLeft,
          slotWidth,
          fromActive: pressedSlot === activeIndex,
          active: false,
          aborted: false,
          currentIndex: activeIndex,
        };
      }}
      onPointerMove={event => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== event.pointerId || drag.aborted) return;
        const dx = event.clientX - drag.startX;
        const dy = event.clientY - drag.startY;
        if (!drag.active) {
          if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
          if (Math.abs(dy) > Math.abs(dx)) {
            drag.aborted = true;
            return;
          }
          drag.active = true;
          try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* synthetic pointer events */ }
        }
        const raw = drag.fromActive
          ? drag.startIndex + dx / drag.slotWidth
          : (event.clientX - drag.innerLeft) / drag.slotWidth - 0.5;
        const clamped = Math.max(0, Math.min(count - 1, raw));
        drag.currentIndex = clamped;
        setDragIndex(clamped);
      }}
      onPointerUp={event => {
        if (dragRef.current?.pointerId !== event.pointerId) return;
        endDrag(true, event.currentTarget, event.pointerId);
      }}
      onPointerCancel={event => {
        if (dragRef.current?.pointerId !== event.pointerId) return;
        endDrag(false, event.currentTarget, event.pointerId);
      }}
      onLostPointerCapture={event => {
        // Touch capture moves from the pressed item to the group when dragging starts.
        if (event.target !== event.currentTarget) return;
        if (dragRef.current?.pointerId !== event.pointerId || !dragRef.current.active) return;
        endDrag(false);
      }}
      className={cn(
        "relative inline-grid auto-cols-fr grid-flow-col items-stretch nested-surface bg-border select-none touch-pan-y dark:bg-background/80",
        disabled && "opacity-40",
        className,
      )}
      {...props}
    >
      <div aria-hidden="true" className="pointer-events-none absolute inset-(--pds-inset)">
        <div
          data-slot="toggle-group-thumb"
          className={cn(
            radius.nested, "h-full bg-background shadow-xs ring-1 ring-border/60 dark:bg-secondary dark:ring-input/80",
            dragIndex === null && cn(motion.slide, "motion-safe:transition-transform"),
          )}
          style={{
            width: `${100 / count}%`,
            transform: `translate3d(${thumbIndex * 100}%, 0, 0)`,
          }}
        />
      </div>
      {options.map((option, index) => (
        <ToggleGroupPrimitive.Item
          key={option.value}
          value={option.value}
          data-slot="toggle-group-item"
          data-variant="sliding"
          className={cn(
            radius.nested, spacing.inset, typeStyle.control, controlSize.compact, controlState.inset, motion.feedback,
            "relative z-10 flex items-center justify-center whitespace-nowrap transition-colors disabled:pointer-events-none",
            visualIndex === index ? "font-semibold text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {option.label}
        </ToggleGroupPrimitive.Item>
      ))}
    </ToggleGroupPrimitive.Root>
  );
}

export { SlidingToggleGroup, ToggleGroup, ToggleGroupItem };
