import { addons } from "storybook/manager-api";

// Controls and usage references live with the examples, including on phones.
addons.setConfig({ layout: { showPanel: false } });

// The sidebar keeps focus on its row while expanding a group. When focus is
// inside the preview, move it to the row before the tree handles the press.
document.addEventListener("pointerdown", event => {
  if (event.button !== 0 || !(document.activeElement instanceof HTMLIFrameElement)) return;
  if (event.target instanceof Element && event.target.closest('[role="treegrid"] button')) {
    event.target.closest<HTMLElement>('[role="row"]')?.focus({ preventScroll: true });
  }
}, true);
