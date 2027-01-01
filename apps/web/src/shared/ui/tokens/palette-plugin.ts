import plugin from "tailwindcss/plugin";
import { palettes } from "./palette.ts";

// Emit opaque sRGB values for the app and for nested theme previews.
function variables(palette: typeof palettes.light) {
  return Object.fromEntries(palette.flat().map(({ name, hex }) => [name, hex]));
}

export default plugin(({ addBase }) => {
  addBase({ ":root, .light": variables(palettes.light), ".dark": variables(palettes.dark) });
});
