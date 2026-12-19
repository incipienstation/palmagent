import { useLayoutEffect, useState, type ComponentProps, type ReactNode, type RefObject } from "react";
import { ComposerInput, ComposerSurface } from "@/components/ComposerPrimitives";
import { InputGroupAddon } from "@/components/ui/input-group";
import { cn } from "@/lib/utils";

export function useComposerLayout(textarea: RefObject<HTMLTextAreaElement | null>, {
  hasDraft, forceExpanded, allowInline,
}: { hasDraft: boolean; forceExpanded?: boolean; allowInline?: boolean }) {
  const [focused, setFocused] = useState(false);
  useLayoutEffect(() => {
    // Replacing a focused action (Send becoming Stop) can skip blur.
    if (focused && !textarea.current?.closest(".composer")?.contains(document.activeElement)) setFocused(false);
  });
  const inline = !!allowInline && !forceExpanded && (!hasDraft || CSS.supports("field-sizing", "content"));
  return { expanded: !inline && !!(hasDraft || focused || forceExpanded), inline, setFocused };
}

type FieldProps = ComponentProps<typeof ComposerSurface> & {
  layout: ReturnType<typeof useComposerLayout>;
  input: Omit<ComponentProps<typeof ComposerInput>, "expanded">;
  leading?: ReactNode;
  actions: ReactNode;
};

// Keep the native editor mounted across focus, toolbar, and voice transitions.
// Extra content (attachments, notices, edit state) follows it in the DOM.
export function ComposerField({ layout, input, leading, actions, children, ...surface }: FieldProps) {
  return <ComposerSurface {...surface} data-expanded={layout.expanded} data-inline-compose={layout.inline || undefined}
    data-leading-control={leading ? undefined : "false"}
    onFocusCapture={event => {
      // React also bubbles focus from portalled menus.
      if (event.currentTarget.contains(event.target)) layout.setFocused(true);
    }}
    onBlurCapture={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) layout.setFocused(false);
    }}>
    <ComposerInput {...input} expanded={layout.expanded} />
    {children}
    {leading && <InputGroupAddon align="inline-start" className="composer-toolbar order-2 shrink-0">{leading}</InputGroupAddon>}
    {/* Inline actions need their intrinsic width. Size containment would collapse it to zero. */}
    <InputGroupAddon align="inline-end" className={cn("composer-toolbar composer-actions min-w-0 justify-end gap-1",
      !layout.inline && (leading ? "flex-1 @container/commands" : "basis-full"))}>
      {actions}
    </InputGroupAddon>
  </ComposerSurface>;
}
