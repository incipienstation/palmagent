// Inputs are CSS pixels at the default text scale. Emit rem so zoom and text size work together.
export const feedbackTiming = { delay: 150, minimum: 300, transition: 160 } as const;

export const foundationConfig = {
  typography: { base: 14, ratio: 1.2, reading: 16 },
  spacing: { unit: 4 },
  radius: { base: 4, multiplier: 1 },
  motion: { multiplier: 1, easing: "cubic-bezier(0.2, 0, 0, 1)" },
  touch: { minimum: 44 },
};

export function generateScales(config: typeof foundationConfig) {
  const { typography, spacing, radius, motion, touch } = config;
  const rem = (px: number) => px / 16 + "rem";
  const step = (n: number) => rem(spacing.unit * n);
  const curve = (n: number) => rem(radius.base * radius.multiplier * n);
  const duration = (ms: number) => Math.round(motion.multiplier * ms) + "ms";
  const sizes = {
    xs: Math.round(typography.base / typography.ratio),
    sm: typography.base,
    list: (typography.base + typography.reading) / 2,
    base: typography.reading,
    lg: Math.round(typography.base * typography.ratio),
    xl: Math.round(typography.base * typography.ratio ** 2),
    "2xl": Math.round(typography.base * typography.ratio ** 3),
  };
  const type = Object.entries(sizes).flatMap(([key, px]) => [
    ["--pds-type-" + key, rem(px)],
    // Give small supporting copy breathing room, then tighten larger headings.
    ["--pds-leading-" + key, rem(Math.round(px * (px <= sizes.xs ? 1.5 : px >= sizes.xl ? 1.3 : 1.45) / 2) * 2)],
  ]);
  return {
    ...Object.fromEntries(type),
    "--spacing": step(1),
    "--pds-radius-inner": curve(1),
    "--pds-radius-element": curve(2),
    "--pds-radius-container": curve(3),
    "--pds-radius-page": curve(7),
    "--pds-size-sm": step(7),
    "--pds-size-md": step(8),
    "--pds-size-lg": step(9),
    "--pds-touch": rem(touch.minimum),
    "--pds-time-indicator": duration(feedbackTiming.transition),
    "--pds-time-fast": duration(140),
    "--pds-time-medium": duration(200),
    "--pds-time-slow": duration(320),
    "--pds-ease": motion.easing,
  };
}
