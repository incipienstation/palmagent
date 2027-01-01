import type { ReactNode } from "react";
import { CopyButton, ActionFeedbackArea } from "./TransferActions";
import { Inline, Stack, Surface, Text } from "../primitives/layout";

// Let the surrounding sheet or page own the inset and scrolling. A section
// keeps its heading close to its contents, even when its action wraps.
export function DetailSection({ title, label, action, children }: {
  title: ReactNode; label?: string; action?: ReactNode; children: ReactNode;
}) {
  return <Stack asChild gap="compact">
    <section aria-label={label} className="wrap-anywhere">
      <Inline wrap justify="between" gap="related">
        <Text asChild variant="control" weight="semibold"><h3>{title}</h3></Text>
        {action}
      </Inline>
      {children}
    </section>
  </Stack>;
}

// The value stays selectable when clipboard permission is unavailable.
export function CopyableValue({ value, label }: { value: string; label: string }) {
  return <Surface className="px-3 py-1">
    <ActionFeedbackArea>
      <Inline>
        <code className="min-w-0 flex-1 py-1.5 text-xs whitespace-pre-wrap wrap-anywhere select-text">{value}</code>
        <CopyButton size="icon-sm" value={value} label={label} />
      </Inline>
    </ActionFeedbackArea>
  </Surface>;
}

export function DetailRows({ children }: { children: ReactNode }) {
  return <ul className="min-w-0 divide-y wrap-anywhere [&>li]:min-w-0">{children}</ul>;
}
