import Color from "colorjs.io";
import brand from "../../brand.json" with { type: "json" };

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

// Each stop sets the OKLCH lightness percentage and the fraction of peak
// chroma. Gray needs its own targets for surfaces, borders and text.
type Scale = Record<Tone, [lightness: number, strength: number, gray: number]>;
const scales: Record<Mode, Scale> = {
  light: {
    50:  [96, 0.135, 96],
    100: [93, 0.23, 93],
    200: [88, 0.45, 91],
    300: [80, 0.68, 88],
    400: [72, 0.85, 85],
    500: [63, 1, 63],
    600: [51, 0.90, 51],
    700: [47, 0.82, 47],
    800: [44, 0.74, 38],
    900: [32, 0.32, 24],
    950: [20, 0.17, 20],
  },
  dark: {
    50:  [28, 0.26, 17],
    100: [32, 0.32, 24],
    200: [38, 0.52, 28],
    300: [44, 0.74, 32],
    400: [56, 0.98, 38],
    500: [68, 0.92, 56],
    600: [72, 0.85, 68],
    700: [80, 0.68, 72],
    800: [85, 0.55, 91],
    900: [88, 0.45, 93],
    950: [91, 0.32, 96],
  },
};

// Share exact brand colors with app icons, browser chrome and control states.
const anchors: Record<Mode, Partial<Record<Family, Partial<Record<Tone, string>>>>> = {
  light: {
    teal: { 50: brand.light.accent, 600: brand.light.primary, 800: brand.light["primary-active"] },
  },
  dark: {
    gray: { 50: brand.dark.chrome },
    teal: {
      50: brand.dark["primary-foreground"], 100: brand.dark.accent,
      800: brand.dark.primary, 950: brand.dark["primary-active"],
    },
  },
};

// Keep bright teals in balance with neighboring hues on dark surfaces.
// Corrections follow the lightness target wherever it occurs in either mode.
const tealAdjustments: Partial<Record<number, { lightness?: number; chroma: number }>> = {
  93: { lightness: 92.5, chroma: 0.043 },
  88: { lightness: 86.73, chroma: 0.087 },
  80: { lightness: 79.1, chroma: 0.115 },
  47: { chroma: 0.078 },
  38: { chroma: 0.059 },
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
  const [level, strength, gray] = scales[mode][tone];
  let hue: number = families[family].hue;
  let targetLightness = family === "gray" ? gray : level;
  let targetChroma = families[family].peak * strength;
  if (family === "red" && mode === "light" && tone === 200) {
    // Keep the pressed danger fill distinct from hover at the existing contrast.
    targetLightness = 91;
    targetChroma = families.red.peak * 0.32;
  }
  if (family === "slate" && mode === "dark" && tone === 950) {
    // The switch thumb uses an almost white slate in dark mode.
    targetLightness = 96;
    targetChroma = families.slate.peak * 0.135;
  }
  if (family === "teal") {
    if (level >= 80) hue = 181;
    const adjustment = tealAdjustments[level];
    targetLightness = adjustment?.lightness ?? level;
    targetChroma = adjustment?.chroma ?? targetChroma;
  }
  if (family === "amber") {
    // Keep tints airy, move brown-looking ink toward orange, and lift gold
    // text on dark surfaces. Preserve enough headroom for normal-size text.
    // Dark fills stay golden to distinguish them from failure red.
    hue = level < 51 ? Math.min(76, 57 + (51 - level)) : Math.min(86, level + 6);
    if (level >= 91) { targetLightness += 0.5; targetChroma *= 0.93; }
    if (level === 80) { targetLightness += 1.5; targetChroma *= 1.18; }
    if (level === 51) targetLightness += 1;
  }
  const anchor = anchors[mode][family]?.[tone];
  const hex = anchor ?? fit(targetLightness / 100, targetChroma, hue);
  const [lightness, chroma, angle] = new Color(hex).to("oklch").coords;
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
