// Roles compose complete utilities so Tailwind can discover them and cn() can resolve overrides.
// Typography uses the native rem scale. Each role sets size, line height and weight together.
export const typeStyle = {
  page: "text-2xl/8 font-semibold tracking-tight",
  title: "text-lg/7 font-semibold",
  heading: "text-base/6 font-medium",
  body: "text-base/6 font-normal",
  control: "text-sm/5 font-medium",
  detail: "text-sm/5 font-normal",
  caption: "text-xs/4 font-medium",
  note: "text-xs/4 font-normal",
  code: "font-mono text-sm/5 font-normal",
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

export const radius = {
  small: "rounded-(--pds-radius-small)",
  row: "rounded-(--pds-radius-row)",
  control: "rounded-(--pds-radius-control)",
  surface: "rounded-(--pds-radius-surface)",
  overlay: "rounded-(--pds-radius-overlay)",
  panel: "rounded-(--pds-radius-panel)",
  pill: "rounded-full",
} as const;

export const iconSize = {
  inline: "size-(--pds-icon-inline)",
  row: "size-(--pds-icon-row)",
  action: "size-(--pds-icon-action)",
} as const;

export const controlSize = {
  mini: "h-(--pds-control-mini)",
  compact: "h-(--pds-control-compact)",
  button: "h-(--pds-control-height)",
  large: "h-(--pds-control-large)",
  compactIcon: "size-(--pds-control-icon-compact)",
  icon: "size-(--pds-control-icon)",
  touch: "size-(--pds-control-height)",
  target: "min-h-(--pds-control-height)",
  row: "min-h-(--pds-item-height)",
} as const;

export const densities = ["compact", "default", "comfortable"] as const;
export type Density = typeof densities[number];

export const motion = {
  feedback: "duration-(--pds-duration-feedback) ease-in-out",
  slide: "duration-(--pds-duration-slide) ease-out",
  reveal: "duration-(--pds-duration-reveal) ease-out motion-reduce:animate-none",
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
  edge: "selection-edge",
  line: "selection-line",
} as const;

// Preserve native disabled and busy semantics. The caller decides when to block input.
export const controlState = {
  focus: "outline-none focus-visible:control-focus",
  inset: "outline-none focus-visible:inset-focus",
  feedback: "disabled:opacity-50 aria-disabled:opacity-50 aria-busy:cursor-progress",
  invalid: "aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40",
} as const;
