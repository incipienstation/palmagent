import Color from "colorjs.io";
import brand from "../../brand.json" with { type: "json" };

// Steps are nominal OKLCH lightness percentages. Denser stops near the ends
// separate surfaces and control states in both themes.
export const tones = [98, 96, 93, 91, 88, 85, 80, 72, 68, 63, 56, 51, 47, 44, 38, 32, 28, 24, 20, 17] as const;
type Tone = typeof tones[number];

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

// Keep the shared brand anchors exact across CSS, app icons and browser chrome.
const anchors: Partial<Record<Family, Partial<Record<Tone, string>>>> = {
  gray: { 17: brand.dark.chrome },
  teal: {
    96: brand.light.accent, 91: brand.dark["primary-active"], 85: brand.dark.primary,
    51: brand.light.primary, 44: brand.light["primary-active"],
    32: brand.dark.accent, 28: brand.dark["primary-foreground"],
  },
};

// Relative chroma tapers toward pale backgrounds and dark ink. A fixed
// fraction of maximum display chroma would make near-white yellow too vivid.
const strength: Record<Tone, number> = {
  98: 0.065, 96: 0.135, 93: 0.23, 91: 0.32, 88: 0.45, 85: 0.55, 80: 0.68,
  72: 0.85, 68: 0.92, 63: 1, 56: 0.98, 51: 0.90, 47: 0.82, 44: 0.74,
  38: 0.52, 32: 0.32, 28: 0.26, 24: 0.21, 20: 0.17, 17: 0.13,
};

// Keep bright teals in balance with neighboring hues on dark surfaces.
// Steps 91 and 85 come from the shared brand colors above.
const tealAdjustments: Partial<Record<Tone, { lightness?: number; chroma: number }>> = {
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

function swatch(family: Family, tone: Tone) {
  let hue: number = families[family].hue;
  let targetLightness: number = tone;
  let targetChroma = families[family].peak * strength[tone];
  if (family === "teal") {
    if (tone >= 80) hue = 181;
    const adjustment = tealAdjustments[tone];
    targetLightness = adjustment?.lightness ?? tone;
    targetChroma = adjustment?.chroma ?? targetChroma;
  }
  if (family === "amber") {
    // Keep tints airy, move brown-looking ink toward orange, and lift gold
    // text on dark surfaces. Preserve enough headroom for normal-size text.
    // Dark fills stay golden to distinguish them from failure red.
    hue = tone < 51 ? Math.min(76, 57 + (51 - tone)) : Math.min(86, tone + 6);
    if (tone >= 91) { targetLightness += 0.5; targetChroma *= 0.93; }
    if (tone === 80) { targetLightness += 1.5; targetChroma *= 1.18; }
    if (tone === 51) targetLightness += 1;
  }
  const anchor = anchors[family]?.[tone];
  const hex = anchor ?? fit(targetLightness / 100, targetChroma, hue);
  const [lightness, chroma, angle] = new Color(hex).to("oklch").coords;
  return {
    family, tone, hex, name: `--pds-${family}-${tone}`, anchor: !!anchor,
    lightness: lightness! * 100, chroma: chroma!, hue: angle,
  };
}

export const palette = familyNames.map(family => {
  const steps = tones.map(tone => swatch(family, tone));
  for (const [i, step] of steps.entries()) {
    if (i && step.lightness >= steps[i - 1].lightness) {
      throw new Error(`${step.name} must be darker than ${steps[i - 1].name}`);
    }
  }
  return steps;
});
