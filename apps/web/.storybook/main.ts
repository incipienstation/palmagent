import { checkCatalog, sortCatalog, catalog } from "./catalog.ts";
import { brandStyles } from "../src/design-system/tokens/brand.ts";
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
  previewHead: head => preserveStoryLinks(head) + `<style>${brandStyles}</style>`,
  stories: ["../src/design-system/*.stories.tsx"],
  framework: {
    name: "@storybook/react-vite",
    options: { builder: { viteConfigPath: ".storybook/vite.config.ts" } },
  },
  // Keep existing CSF identifiers while filing examples by the decision they illustrate.
  experimental_indexers: async (indexers = []) => indexers.map(indexer => ({
    ...indexer,
    async createIndex(file, options) {
      const entries = await indexer.createIndex(file, options);
      return entries.map(entry => {
        const page = entry.__id && catalog.get(entry.__id);
        return page ? { ...entry, title: options.makeTitle("PDS/" + page.section), name: page.name } : entry;
      });
    },
  })),
  storySorts: [sortCatalog],
  async viteFinal(config, { configType, presets }) {
    if (configType === "PRODUCTION") {
      const index = await presets.apply("storyIndexGenerator");
      if (!index) throw new Error("Missing Storybook index");
      checkCatalog((await index.getIndex()).entries);
    }
    return config;
  },
  staticDirs: [{ from: "../public/licenses", to: "/licenses" }],
  typescript: { reactDocgen: false },
  core: { disableTelemetry: true },
} satisfies StorybookConfig;
