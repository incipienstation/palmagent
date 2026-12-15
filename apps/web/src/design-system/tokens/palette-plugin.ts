import plugin from "tailwindcss/plugin";
import { palette } from "./palette";

// Compute at build time. Only opaque sRGB values reach the application.
export default plugin(({ addBase }) => {
  addBase({ ":root": Object.fromEntries(palette.flat().map(({ name, hex }) => [name, hex])) });
});
