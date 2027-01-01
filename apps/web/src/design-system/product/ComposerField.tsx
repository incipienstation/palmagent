import { createContext, useLayoutEffect, useState, type ComponentProps, type ReactNode, type RefObject } from "react";
import { ComposerInput } from "@/components/ComposerPrimitives";
import { InputGroup, InputGroupAddon } from "@/shared/ui/input-group";
import { floatingField } from "@/shared/ui/controls";
import { cn } from "@/shared/lib/utils";

// Only warnings leave the toolbar. Standalone usage controls have no composer.
export const UsageNoticeTarget = createContext<HTMLDivElement | null | undefined>(undefined);

export function useComposerLayout(textarea: RefObject<HTMLTextAreaElement | null>, {
  hasDraft, forceExpanded,
}: { hasDraft: boolean; forceExpanded?: boolean }) {
  const [focused, setFocused] = useState(false);
  useLayoutEffect(() => {
    // Replacing a focused action (Send becoming Stop) can skip blur.
    if (focused && !textarea.current?.closest(".composer")?.contains(document.activeElement)) setFocused(false);
  });
  return { expanded: hasDraft || focused || !!forceExpanded, focused, setFocused };
}

type FieldProps = ComponentProps<typeof InputGroup> & {
  pending?: boolean;
  layout: ReturnType<typeof useComposerLayout>;
  input: Omit<ComponentProps<typeof ComposerInput>, "expanded">;
  usage?: ReactNode;
  leading?: ReactNode;
  actions: ReactNode;
};

// Keep the native editor mounted across focus, toolbar, and voice transitions.
// Extra content (attachments, notices, edit state) follows it in the DOM.
export function ComposerField({ layout, input, usage, leading, actions, children, pending, className, ...surface }: FieldProps) {
  const [notice, setNotice] = useState<HTMLDivElement | null>(null);
  const inline = !leading || !layout.expanded;
  const field = <InputGroup {...surface} className={cn(floatingField, "composer overflow-clip p-1", pending && "composer-pending", className)}
    data-expanded={layout.expanded}
    data-inline={inline || undefined}
    onFocusCapture={event => {
      // Expanding on pointer focus can move Stop before the click lands.
      if (!event.currentTarget.contains(event.target) || event.target.closest('[data-usage], [data-composer-action="stop"]')) return;
      layout.setFocused(true);
    }}
    onBlurCapture={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) layout.setFocused(false);
    }}>
    <ComposerInput {...input} expanded={layout.expanded} />
    {children}
    {leading && <InputGroupAddon align="inline-start" className={cn("composer-toolbar shrink-0", !inline && "order-2")}>
      {leading}
    </InputGroupAddon>}
    <UsageNoticeTarget value={notice}>{usage}</UsageNoticeTarget>
    <InputGroupAddon align="inline-end" className={cn("composer-toolbar composer-actions min-w-0 justify-end gap-1",
      inline ? "ml-auto shrink-0 self-end" : "flex-1 @container/commands")}>
      {actions}
    </InputGroupAddon>
  </InputGroup>;
  return <>
    {usage && <div ref={setNotice} className="empty:hidden" />}
    {field}
  </>;
}
