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
  related: "gap-1",
  compact: "gap-2",
  row: "gap-3",
  section: "gap-5",
  inset: "px-3",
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
  button: "h-11",
  touch: "size-11",
  row: "min-h-12",
} as const;
