import { iconSize } from "@/design-system/tokens/foundations";
import { Icon, Stack, Surface, Text } from "@/design-system/primitives/layout";
import { Spinner } from "@/components/ui/spinner";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";

// Shared empty state — centered icon badge + title + subline + optional CTA.
// Used by Inbox / Routines / Usage when they have nothing to show.
export function EmptyState({
  icon: Glyph,
  pending = false,
  title,
  subtitle,
  action,
  children,
}: {
  icon: LucideIcon;
  pending?: boolean;
  title: string;
  subtitle?: string;
  /** Optional primary CTA. */
  action?: { label: string; onClick: () => void };
  children?: ReactNode;
}) {
  return (
    <Stack align="center" justify="center" gap="group" className="px-6 py-16 text-center">
      <Surface radius="pill" padding="row" className="text-faint">
        {pending ? <Spinner className={iconSize.action} /> : <Icon icon={Glyph} size="action" />}
      </Surface>
      <Stack gap="related" align="center" className="max-w-full wrap-anywhere">
        <Text asChild variant="heading" tone="strong"><p role={pending ? "status" : undefined}>{title}</p></Text>
        {subtitle && <Text asChild variant="detail" tone="muted" className="max-w-72"><p>{subtitle}</p></Text>}
      </Stack>
      {children && <Stack gap="row" align="center" className="w-full max-w-xs">{children}</Stack>}
      {action && <Button onClick={action.onClick}>{action.label}</Button>}
    </Stack>
  );
}
