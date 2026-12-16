// Compose complete Tailwind utilities so cn() can resolve local overrides.
// Rem-based roles inherit the user's text scale.
export const typeStyle = {
  title: "text-lg/7 font-semibold",
  body: "text-base/6 font-normal",
  control: "text-sm/5 font-medium",
  detail: "text-sm/5 font-normal",
  caption: "text-xs/4 font-medium",
} as const;

export const spacing = {
  related: "gap-(--pds-space-related)",
  compact: "gap-(--pds-space-compact)",
  row: "gap-(--pds-space-row)",
  section: "gap-(--pds-space-section)",
  inset: "px-(--pds-space-inset)",
} as const;

export const radius = {
  small: "rounded-lg",
  row: "rounded-xl",
  control: "rounded-2xl",
  surface: "rounded-2xl",
  pill: "rounded-full",
} as const;

export const iconSize = {
  inline: "size-4",
  row: "size-5",
  action: "size-6",
} as const;

export const controlSize = {
  button: "h-(--pds-control-height)",
  touch: "size-(--pds-control-height)",
  row: "min-h-(--pds-item-height)",
} as const;

export const densities = ["compact", "default", "comfortable"] as const;
export type Density = typeof densities[number];

// Preserve native disabled and busy semantics. The caller decides when to block input.
export const controlState = {
  feedback: "disabled:opacity-50 aria-disabled:opacity-50 aria-busy:cursor-progress",
  invalid: "aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40",
} as const;
