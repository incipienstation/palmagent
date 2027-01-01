import Color from "colorjs.io";
import brand from "../../../brand.json" with { type: "json" };

// Steps are stable token names. Each theme orders them from subtle to strong.
export const tones = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950] as const;
type Tone = typeof tones[number];
type Mode = keyof typeof brand;

const families = {
  gray:   { hue: 0,   peak: 0 },
  slate:  { hue: 254, peak: 0.032 },
  teal:   { hue: 185, peak: 0.135 },
  green:  { hue: 148, peak: 0.160 },
  blue:   { hue: 254, peak: 0.188 },
  purple: { hue: 296, peak: 0.195 },
  red:    { hue: 24,  peak: 0.205 },
  amber:  { hue: 81,  peak: 0.170 },
};
type Family = keyof typeof families;
const familyNames = Object.keys(families) as Family[];

// All families share one OKLCH lightness curve per theme. Each pair sets
// lightness (%) and the fraction of peak chroma. Tight stops around the
// brand colors separate action states without shifting the whole family.
type Scale = Record<Tone, [lightness: number, strength: number]>;
const scales: Record<Mode, Scale> = {
  light: {
    50:  [96, 0.135],
    100: [92.5, 0.23],
    200: [86.73, 0.45],
    300: [79.1, 0.68],
    400: [72, 0.85],
    500: [63, 1],
    600: [51, 0.90],
    700: [47, 0.82],
    800: [44, 0.74],
    900: [29, 0.29],
    950: [20, 0.17],
  },
  dark: {
    50:  [24, 0.21],
    100: [27.7, 0.26],
    200: [32.2, 0.32],
    300: [38, 0.52],
    400: [47, 0.82],
    500: [56, 0.98],
    600: [68, 0.92],
    700: [76, 0.77],
    800: [84.3, 0.58],
    900: [86.73, 0.45],
    950: [90, 0.34],
  },
};

// Share exact brand colors with app icons, browser chrome and control states.
const anchors: Record<Mode, Partial<Record<Family, Partial<Record<Tone, string>>>>> = {
  light: {
    teal: { 50: brand.light.accent, 600: brand.light.primary, 800: brand.light["primary-active"] },
  },
  dark: {
    teal: {
      100: brand.dark["primary-foreground"], 200: brand.dark.accent,
      800: brand.dark.primary, 950: brand.dark["primary-active"],
    },
  },
};

// The same teal highlight can appear at different steps across themes.
const tealChroma: Partial<Record<number, number>> = {
  92.5: 0.043, 86.73: 0.087, 79.1: 0.115, 47: 0.078, 38: 0.059,
};

// Reduce only chroma until the swatch fits sRGB. Clipping the output RGB
// channels independently at the boundary would shift both hue and lightness.
function fit(lightness: number, chroma: number, hue: number) {
  const color = new Color("oklch", [lightness, chroma, hue]);
  let low = 0, high = chroma;
  if (!color.inGamut("srgb", { epsilon: 0 })) {
    while (high - low > 0.00001) {
      const mid = (low + high) / 2;
      color.coords[1] = mid;
      if (color.inGamut("srgb", { epsilon: 0 })) low = mid;
      else high = mid;
    }
    color.coords[1] = low;
  }
  return color.to("srgb").toString({ format: "hex", collapse: false });
}

function swatch(mode: Mode, family: Family, tone: Tone) {
  const [level, strength] = scales[mode][tone];
  let hue: number = families[family].hue;
  let targetChroma = families[family].peak * strength;
  if (family === "teal") {
    if (level >= 79) hue = 181;
    targetChroma = tealChroma[level] ?? targetChroma;
  }
  if (family === "amber") {
    // Warm the ink and soften pale tints without changing the shared curve.
    hue = level < 51 ? Math.min(76, 57 + (51 - level)) : Math.min(86, level + 6);
    if (level >= 90) targetChroma *= 0.93;
    if (level >= 76 && level < 80) targetChroma *= 1.18;
  }
  const anchor = anchors[mode][family]?.[tone];
  const hex = anchor ?? fit(level / 100, targetChroma, hue);
  const [lightness, chroma, angle] = new Color(hex).to("oklch").coords;
  // Bound drift after brand overrides, gamut fitting and 8-bit rounding.
  if (Math.abs(lightness! * 100 - level) > 0.5) {
    throw new Error(`${mode} ${family} ${tone} exceeds its OKLCH lightness target tolerance`);
  }
  return {
    family, tone, hex, name: `--pds-${family}-${tone}`, anchor: !!anchor,
    lightness: lightness! * 100, chroma: chroma!, hue: angle,
  };
}

function buildPalette(mode: Mode) {
  return familyNames.map(family => {
    const steps = tones.map(tone => swatch(mode, family, tone));
    for (const [i, step] of steps.entries()) {
      if (!i) continue;
      const delta = step.lightness - steps[i - 1].lightness;
      if (mode === "light" ? delta >= 0 : delta <= 0) {
        throw new Error(`${step.name} breaks the ${mode} lightness scale`);
      }
    }
    return steps;
  });
}

export const palettes = { light: buildPalette("light"), dark: buildPalette("dark") };
