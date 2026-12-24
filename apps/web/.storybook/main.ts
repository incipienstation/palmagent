import { checkCatalog, sortCatalog } from "./catalog";
import type { StorybookConfig } from "@storybook/react-vite";

// Preserve bookmarked stories in both the manager and the standalone frame.
const preserveStoryLinks = (head = "") => head + `<script>
  (() => {
    const url = new URL(location.href);
    const redirects = new Map([
      ["pds-components--settings", "pds-patterns--settings"],
      ["pds-patterns--responsive-overlay", "pds-patterns--overlay"],
    ]);
    for (const [key, prefix] of [["path", "/story/"], ["id", ""]]) {
      const path = url.searchParams.get(key);
      const target = path?.startsWith(prefix) && redirects.get(path.slice(prefix.length));
      if (target) {
        url.searchParams.set(key, prefix + target);
        history.replaceState(history.state, "", url);
      }
    }
  })();
</script>`;

export default {
  managerHead: preserveStoryLinks,
  previewHead: preserveStoryLinks,
  stories: ["../src/design-system/*.stories.tsx"],
  framework: {
    name: "@storybook/react-vite",
    options: { builder: { viteConfigPath: ".storybook/vite.config.ts" } },
  },
  storySorts: [sortCatalog],
  async viteFinal(config, { configType, presets }) {
    if (configType === "PRODUCTION") {
      const index = await presets.apply("storyIndexGenerator");
      if (!index) throw new Error("Missing Storybook index");
      checkCatalog((await index.getIndex()).entries);
    }
    return config;
  },
  typescript: { reactDocgen: false },
  core: { disableTelemetry: true },
} satisfies StorybookConfig;
