import type { Preview } from "@storybook/react-vite";
import { useArgs, useGlobals } from "storybook/preview-api";
import { PreviewContext } from "../src/design-system/Preview";
import "../src/index.css";
import "./preview.css";

export default {
  initialGlobals: { theme: "light" },
  decorators: [(Story, { id }) => {
    const [{ theme }, updateGlobals] = useGlobals();
    const [args, update] = useArgs();
    return <PreviewContext value={{ id, args, update, dark: theme === "dark",
      setDark: dark => updateGlobals({ theme: dark ? "dark" : "light" }) }}>
      <Story />
    </PreviewContext>;
  }],
} satisfies Preview;
