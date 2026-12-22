// The catalog and browser checks share exactly the same allowed pairs.
// 4.5 applies to normal text, 3 to essential non-text indicators.
export const statusRoles = ["queued", "running", "approval", "input", "idle", "failed", "cancelled", "archived"] as const;

export type ColorPair = { ink: string; fill: string; minimum: number };

function pair(ink: string, fill: string, minimum = 4.5): ColorPair {
  return { ink, fill, minimum };
}

export const colorPairs = [
  ...["canvas", "surface", "elevated", "secondary"].flatMap(surface => [
    ...["default", "muted", "strong", "faint"].map(text => pair("text-" + text, "fill-" + surface)),
    pair("indicator-selected", "fill-" + surface, 3),
    pair("ring-focus", "fill-" + surface, 3),
    pair("icon-connected", "fill-" + surface, 3),
  ]),
  ...["", "-hover", "-pressed"].flatMap(state => [
    pair("text-on-action", "fill-action" + state),
    pair("text-on-danger-subtle" + state, "fill-danger-subtle" + state),
  ]),
  pair("feedback-error", "fill-canvas", 3),
  pair("feedback-error", "fill-surface", 3),
  pair("feedback-progress", "feedback-track", 3),
  pair("fill-switch-thumb", "fill-switch-off", 3),
  pair("fill-switch-off", "fill-surface", 3),
  pair("fill-switch-off", "fill-canvas", 3),
  pair("fill-action", "fill-canvas"),
  pair("fill-action", "fill-surface"),
  pair("text-danger", "fill-selected"),
  pair("text-danger", "fill-elevated"),
  pair("text-danger", "fill-secondary"),
  pair("text-danger", "fill-danger-subtle"),
  pair("text-on-selected", "fill-selected"),
  pair("indicator-selected", "fill-selected", 3),
  pair("ring-focus", "fill-selected", 3),
  ...["danger", "success", "merged", "tool-call", "question"].flatMap(role => [
    pair("text-" + role, "fill-canvas"), pair("text-" + role, "fill-surface"),
  ]),
  ...[...statusRoles, "warning", "info"].flatMap(role => [
    pair("text-on-" + role + "-subtle", "fill-" + role + "-subtle"),
    ...["canvas", "surface", "selected"].map(surface =>
      pair("text-on-" + role + "-subtle", "fill-" + surface, role === "warning" || role === "info" ? 4.5 : 3)),
  ]),
];

// Resolved PDS colors are opaque sRGB. Fail closed on missing references or alpha.
function luminance(hex: string) {
  // Production CSS can shorten #ffffff to #fff.
  if (/^#[0-9a-f]{3}$/i.test(hex)) hex = hex.replace(/[0-9a-f]/gi, digit => digit + digit);
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error("Expected an opaque sRGB color, got " + JSON.stringify(hex));
  const [r, g, b] = [1, 3, 5].map(i => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(ink: string, fill: string) {
  const a = luminance(ink), b = luminance(fill);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
