import { addons } from "storybook/manager-api";

// The color stories have their own controls. Leave room for the whole scale.
addons.setConfig({ layout: { showPanel: false } });
