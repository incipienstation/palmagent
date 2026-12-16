import plugin from "tailwindcss/plugin";
import { foundationConfig, generateScales } from "./scales.ts";

export default plugin(({ addBase }) => {
  addBase({ ":root": generateScales(foundationConfig) });
});
