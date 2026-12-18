import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";

// Render the app's CSS without its API proxy, service worker or public assets.
export default defineConfig({
  publicDir: false,
  resolve: { alias: { "@": fileURLToPath(new URL("../src", import.meta.url)) } },
  plugins: [tailwindcss(), {
    name: "standalone-catalog",
    generateBundle(_, bundle) {
      // A runtime version constant is supplied only by the installed app.
      // An unresolved reference prevents every story in its chunk from opening.
      for (const file of Object.values(bundle)) {
        if (file.type === "chunk" && file.code.includes("__PALMAGENT_WEB_VERSION__")) {
          this.error(`${file.fileName} requires the app runtime. Render a standalone component in Storybook.`);
        }
      }
    },
  }],
});
