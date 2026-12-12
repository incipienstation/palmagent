import type { StorybookConfig } from "@storybook/react-vite";

export default {
  stories: ["../src/design-system/*.stories.tsx"],
  framework: {
    name: "@storybook/react-vite",
    options: { builder: { viteConfigPath: ".storybook/vite.config.ts" } },
  },
  typescript: { reactDocgen: false },
  core: { disableTelemetry: true },
} satisfies StorybookConfig;
