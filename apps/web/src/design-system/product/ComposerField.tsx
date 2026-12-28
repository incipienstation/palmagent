import { useContext, useLayoutEffect, useState, type ComponentProps, type ReactNode, type RefObject } from "react";
import { ComposerInput, ComposerSurface } from "@/components/ComposerPrimitives";
import { InputGroupAddon } from "@/components/ui/input-group";
import { UsageSlot } from "./ConversationDock";
import { cn } from "@/lib/utils";

export function useComposerLayout(textarea: RefObject<HTMLTextAreaElement | null>, {
  hasDraft, forceExpanded,
}: { hasDraft: boolean; forceExpanded?: boolean }) {
  const [focused, setFocused] = useState(false);
  useLayoutEffect(() => {
    // Replacing a focused action (Send becoming Stop) can skip blur.
    if (focused && !textarea.current?.closest(".composer")?.contains(document.activeElement)) setFocused(false);
  });
  return { expanded: hasDraft || focused || !!forceExpanded, setFocused };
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
  const slot = useContext(UsageSlot);
  const inline = !leading || !layout.expanded;
  return <ComposerSurface {...surface} data-expanded={layout.expanded}
    data-inline={inline || undefined}
    onFocusCapture={event => {
      // React also bubbles focus from portalled menus.
      if (event.currentTarget.contains(event.target)) layout.setFocused(true);
    }}
    onBlurCapture={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) layout.setFocused(false);
    }}>
    <ComposerInput {...input} expanded={layout.expanded} />
    {children}
    {leading && <InputGroupAddon align="inline-start" className={cn("composer-toolbar shrink-0", !inline && "order-2")}>
      {leading}
      {slot && layout.expanded && !input.hidden && <div ref={slot} className="empty:hidden" />}
    </InputGroupAddon>}
    <InputGroupAddon align="inline-end" className={cn("composer-toolbar composer-actions min-w-0 justify-end gap-1",
      inline ? "ml-auto shrink-0 self-end" : "flex-1 @container/commands")}>
      {actions}
    </InputGroupAddon>
  </ComposerSurface>;
}
