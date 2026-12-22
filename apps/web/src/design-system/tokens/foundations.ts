// Roles compose complete utilities so Tailwind can discover them and cn() can resolve overrides.
// Typography uses the generated rem scale. Each role sets size, line height and weight together.
export const typeStyle = {
  page: "text-2xl font-semibold tracking-tight",
  title: "text-xl font-semibold tracking-tight",
  heading: "text-lg font-semibold",
  reading: "text-base font-normal",
  body: "text-sm font-normal",
  list: "text-(length:--pds-type-list)/(--pds-leading-list) font-normal",
  field: "text-(length:--pds-field-size)/(--pds-field-leading) font-normal",
  control: "text-sm font-medium",
  detail: "text-sm font-normal",
  caption: "text-xs font-medium",
  note: "text-xs font-normal",
  code: "font-mono text-sm font-normal",
} as const;

export const gaps = {
  tight: "gap-(--pds-space-tight)",
  related: "gap-(--pds-space-related)",
  compact: "gap-(--pds-space-compact)",
  row: "gap-(--pds-space-row)",
  group: "gap-(--pds-space-group)",
  section: "gap-(--pds-space-section)",
} as const;
export const spacing = { ...gaps, inset: "px-(--pds-space-inset)" } as const;

export const radiusScale = {
  inner: "rounded-(--pds-radius-inner)",
  element: "rounded-(--pds-radius-element)",
  container: "rounded-(--pds-radius-container)",
  page: "rounded-(--pds-radius-page)",
  pill: "rounded-full",
} as const;

export const radius = {
  small: "rounded-(--pds-radius-small)",
  row: "rounded-(--pds-radius-row)",
  control: "rounded-(--pds-radius-control)",
  surface: "rounded-(--pds-radius-surface)",
  overlay: "rounded-(--pds-radius-overlay)",
  panel: "rounded-(--pds-radius-panel)",
  pill: radiusScale.pill,
  nested: "nested-corner",
} as const;

export const iconSize = {
  inline: "size-(--pds-icon-inline)",
  row: "size-(--pds-icon-row)",
  action: "size-(--pds-icon-action)",
} as const;

export const controlSize = {
  compact: "h-(--pds-control-compact)",
  button: "h-(--pds-control-height)",
  large: "h-(--pds-control-large)",
  compactIcon: "size-(--pds-control-compact)",
  icon: "size-(--pds-control-height)",
  touch: "size-(--pds-touch)",
  target: "min-h-(--pds-control-height)",
  row: "min-h-(--pds-item-height)",
} as const;

export const densities = ["compact", "default", "comfortable"] as const;
export type Density = typeof densities[number];

export const motion = {
  indicator: "duration-(--pds-duration-indicator) ease-(--pds-ease) motion-reduce:transition-none",
  feedback: "duration-(--pds-duration-feedback) ease-(--pds-ease)",
  slide: "duration-(--pds-duration-slide) ease-(--pds-ease)",
  panel: "duration-(--pds-duration-panel) ease-(--pds-ease)",
  reveal: "duration-(--pds-duration-reveal) ease-(--pds-ease) motion-reduce:animate-none",
} as const;

export const elevation = {
  flat: "shadow-none",
  raised: "shadow-(--pds-elevation-raised)",
  overlay: "shadow-(--pds-elevation-overlay)",
  panel: "shadow-(--pds-elevation-panel)",
} as const;

export const indicator = {
  focus: "control-focus",
  inset: "inset-focus",
} as const;

// Preserve native disabled and busy semantics. The caller decides when to block input.
export const controlState = {
  focus: "outline-none focus-visible:control-focus",
  inset: "outline-none focus-visible:inset-focus",
  feedback: "disabled:opacity-50 aria-disabled:opacity-50 aria-busy:cursor-progress",
  invalid: "aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40",
} as const;
