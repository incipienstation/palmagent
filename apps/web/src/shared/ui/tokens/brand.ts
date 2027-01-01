import brand from "../../../brand.json" with { type: "json" };

// Insert before first paint in both HTML entry points. The light selector also
// lets a comparison render a light surface inside a dark document.
export const brandStyles = Object.entries(brand).map(([theme, tokens]) => {
  const variables = Object.entries(tokens).map(([key, value]) => `--brand-${key}: ${value};`);
  return `${theme === "light" ? ":root, .light" : ".dark"} { ${variables.join(" ")} }`;
}).join("\n");
