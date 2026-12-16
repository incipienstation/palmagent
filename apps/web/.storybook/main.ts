import { checkCatalog, sortCatalog } from "./catalog";
import type { StorybookConfig } from "@storybook/react-vite";

// Keep bookmarks to the original Settings page working in both the manager and the standalone frame.
const preserveSettingsLink = (head = "") => head + `<script>
  (() => {
    const url = new URL(location.href);
    for (const [key, prefix] of [["path", "/story/"], ["id", ""]]) {
      if (url.searchParams.get(key) === prefix + "pds-components--settings") {
        url.searchParams.set(key, prefix + "pds-patterns--settings");
        history.replaceState(history.state, "", url);
      }
    }
  })();
</script>`;

export default {
  managerHead: preserveSettingsLink,
  previewHead: preserveSettingsLink,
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
