import { test, expect, type Locator, type Page } from "@playwright/test";
import { tasks } from "../fixtures.mjs";
import type { MessageQueue } from "@palmagent/shared";
import { installScopedStream, open, send } from "./_scoped-stream";
import { assertViewportLocked } from "./_helpers";

async function hold(page: Page, button: Locator) {
  // Filling the draft can still be moving the queue row during expansion.
  await button.hover();
  const box = (await button.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down(); await page.waitForTimeout(520); await page.mouse.up();
}
async function setup(page: Page, idle = false) {
  await installScopedStream(page);
  await page.addInitScript(() => {
    Object.assign(window, { vibrations: [] });
    Object.defineProperty(navigator, "vibrate", { configurable: true, value: (ms: number) => { (window as any).vibrations.push(ms); return true; } });
  });
  const state: MessageQueue = { revision: 1, paused: false, runId: "run-1", messages: [] };
  const calls: any[] = [];
  await page.route("**/api/tasks/t-run/messages**", async route => {
    const req = route.request().postDataJSON(); calls.push(req);
    if (req.mode === "queue") state.messages.push({ id: req.clientMessageId, version: 1, status: "queued", mode: "queue", text: req.text, images: req.images, settings: req.settings });
    if (req.action === "save") { state.messages[0].text = req.text; state.messages[0].version++; delete state.messages[0].editingUntil; }
    if (req.action === "edit" || req.action === "renew") state.messages[0].editingUntil = Date.now() + 60000;
    if (req.action === "release") delete state.messages[0].editingUntil;
    if (req.action === "delete" || req.action === "send") state.messages.shift();
    state.revision++;
    await route.fulfill({ json: state });
  });
  await open(page, "t-run");
  await send(page, "t-run", { type: "tasks", tasks: [{ ...tasks.find(t => t.taskId === "t-run")!, ...(idle ? { status: "idle" as const } : {}), messageQueue: state }], historyThrough: 0 });
  return { calls, state };
}

test("queue lists fit short content and scroll long lists and message details", async ({ page }) => {
  const { state } = await setup(page);
  state.messages = Array.from({ length: 10 }, (_, i) => ({
    id: `scroll-${i}`, version: 1, status: "queued", mode: "queue", text: `Prompt ${i + 1}\n${"Long message detail\n".repeat(40)}`,
  }));
  const publish = () => send(page, "t-run", { type: "tasks", tasks: [{ ...tasks.find(t => t.taskId === "t-run")!, messageQueue: state }], historyThrough: 0 });
  await publish();
  const queue = page.getByRole("region", { name: "Message queue" });
  const viewport = queue.locator('[data-radix-scroll-area-viewport]');
  await expect(queue.getByRole("button", { name: /Queued message/ })).toHaveCount(10);
  const listHeight = (await viewport.boundingBox())!.height;
  await expect(page.getByRole("textbox")).toBeInViewport({ ratio: 1 });
  const last = queue.getByRole("button", { name: /Queued message 10:/ });
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport({ ratio: 1 });
  expect(await viewport.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  await last.click();
  const detail = page.getByRole("dialog", { name: "Queued message", exact: true }).locator('[data-radix-scroll-area-viewport]');
  await expect(detail).toBeVisible();
  await expect(detail).toBeInViewport({ ratio: 1 });
  await detail.evaluate(el => { el.scrollTop = el.scrollHeight; });
  expect(await detail.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  state.messages = state.messages.slice(0, 1);
  state.revision++;
  await publish();
  await expect(queue.getByRole("button", { name: /Queued message/ })).toHaveCount(1);
  await expect.poll(async () => (await viewport.boundingBox())!.height).toBeLessThan(listHeight);
  await assertViewportLocked(page);
});

for (const keyboard of [false, true]) test(`queue editing saves in place and restores the ordinary draft (${keyboard ? "keyboard" : "button"})`, async ({ page }) => {
  const { calls } = await setup(page);
  await page.getByRole("textbox").fill("Original queued prompt");
  const control = page.getByRole("button", { name: "Send now", exact: true });
  await control.focus(); await control.press("ArrowDown");
  await page.getByRole("radio", { name: "Queue", exact: true }).click();
  if (keyboard) await page.getByRole("textbox").press("Control+Enter");
  else await page.getByRole("button", { name: "Add to queue" }).click();
  await page.getByRole("textbox").fill("Unsent ordinary draft");
  if (keyboard) await hold(page, page.getByRole("button", { name: /Queued message 1:/ }));
  else await page.getByRole("button", { name: "Actions for queued message 1" }).tap();
  await page.getByRole("button", { name: "Edit message", exact: true }).click();
  await expect(page.getByRole("textbox")).toHaveValue("Original queued prompt");
  await page.getByRole("textbox").fill("Edited queued prompt");
  if (keyboard) await page.getByRole("textbox").press("Meta+Enter");
  else await page.getByRole("button", { name: "Save queued message" }).click();
  await expect(page.getByRole("textbox")).toHaveValue("Unsent ordinary draft");
  await expect(page.getByRole("button", { name: /Queued message 1: Edited queued prompt/ })).toBeVisible();
  expect(calls.find(c => c.action === "save").version).toBe(1);
  expect(calls.filter(c => c.mode)).toHaveLength(1);
});

test("movement cancels long press and does not send; context menu works without haptics", async ({ page }) => {
  const { calls } = await setup(page);
  await page.evaluate(() => Object.defineProperty(navigator, "vibrate", { value: undefined }));
  await page.getByRole("textbox").fill("Keep my draft");
  const control = page.getByRole("button", { name: "Send now", exact: true });
  await control.dispatchEvent("pointerdown", { pointerId: 1, isPrimary: true, button: 0, clientX: 20, clientY: 20 });
  await control.dispatchEvent("pointermove", { pointerId: 1, isPrimary: true, clientX: 20, clientY: 45 });
  await page.waitForTimeout(520);
  await control.dispatchEvent("pointerup", { pointerId: 1 });
  await control.dispatchEvent("click", { detail: 1 });
  expect(calls).toHaveLength(0);
  await expect(page.getByRole("radiogroup", { name: "Message delivery mode" })).toHaveCount(0);
  await control.click({ button: "right" });
  await expect(page.getByRole("radiogroup", { name: "Message delivery mode" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(control).toBeFocused();
  expect(calls).toHaveLength(0);
});

// Mouse hold does not reproduce a phone's compatibility mousedown after touchend.
async function touchHold(page: Page, button: Locator) {
  const box = (await button.boundingBox())!;
  const session = await page.context().newCDPSession(page);
  try {
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
    await page.waitForTimeout(520);
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    // Allow focus-out dismissal and exit animation to run before checking stability.
    await page.waitForTimeout(200);
  } finally { await session.detach(); }
}

test("collapsed composer hold survives input focus and keyboard reflow", async ({ page }) => {
  const { calls } = await setup(page, true);
  const input = page.getByRole("textbox");
  const menu = page.getByRole("radiogroup", { name: "Message delivery mode" });
  await expect(page.getByRole("button", { name: /task settings/ })).toBeHidden();
  await expect(input).not.toBeFocused();
  const box = (await page.getByRole("button", { name: "Send now", exact: true }).boundingBox())!;
  const session = await page.context().newCDPSession(page);
  try {
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
    await expect(menu).toBeVisible();
    expect(await page.evaluate(() => (window as any).vibrations)).toHaveLength(1);
    // Focus and software-keyboard reflow occur during the original touch.
    await input.focus();
    await page.setViewportSize({ width: 360, height: 430 });
    await expect(menu).toBeInViewport({ ratio: 1 });
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.getByRole("radio", { name: "Queue", exact: true }).tap();
    await expect(menu).toBeHidden();
    expect(await page.evaluate(() => (window as any).vibrations)).toHaveLength(2);
  } finally { await session.detach(); }
  // A new deliberate input tap must still dismiss the menu.
  await touchHold(page, page.getByRole("button", { name: "Add to queue", exact: true }));
  await expect(menu).toBeVisible();
  await input.tap();
  await expect(menu).toBeHidden();
  await expect(input).toBeFocused();
  expect(calls).toHaveLength(0);
});

test("touch release keeps Send/Queue open for either selection without sending", async ({ page }) => {
  const { calls } = await setup(page);
  await page.getByRole("textbox").fill("Keep this mobile draft");
  const delivery = page.getByRole("radiogroup", { name: "Message delivery mode" });
  await touchHold(page, page.getByRole("button", { name: "Send now", exact: true }));
  await expect(delivery).toBeVisible();
  expect(calls).toHaveLength(0);
  await page.getByRole("radio", { name: "Queue", exact: true }).tap();
  await expect(delivery).toBeHidden();
  await touchHold(page, page.getByRole("button", { name: "Add to queue", exact: true }));
  await expect(delivery).toBeVisible();
  await page.getByRole("radio", { name: "Send now", exact: true }).tap();
  await expect(page.getByRole("textbox")).toHaveValue("Keep this mobile draft");
  expect(calls).toHaveLength(0);
  await touchHold(page, page.getByRole("button", { name: "Send now", exact: true }));
  await expect(delivery).toBeVisible();
  await page.touchscreen.tap(12, 100);
  await expect(delivery).toBeHidden();
  expect(calls).toHaveLength(0);
  await page.getByRole("button", { name: "Send now", exact: true }).tap();
  await expect.poll(() => calls.length).toBe(1);
  expect(calls[0].mode).toBe("send");
});

test("touch release keeps queued-message actions open and editing preserves the ordinary draft", async ({ page }) => {
  const { calls } = await setup(page);
  await page.getByRole("textbox").fill("Queued from the phone");
  const control = page.getByRole("button", { name: "Send now", exact: true });
  await control.focus(); await control.press("ArrowDown");
  await page.getByRole("radio", { name: "Queue", exact: true }).tap();
  await page.getByRole("button", { name: "Add to queue" }).tap();
  await page.getByRole("textbox").fill("Ordinary mobile draft");
  // Raw touch events use fixed coordinates. Wait for the queued row to be
  // enabled and stable after the draft changes the composer height.
  const queued = page.getByRole("button", { name: /Queued message 1:/ });
  await queued.tap({ trial: true });
  await touchHold(page, queued);
  const edit = page.getByRole("button", { name: "Edit message", exact: true });
  await expect(edit).toBeVisible();
  await expect(page.getByRole("textbox")).toBeFocused();
  expect(calls.filter(call => call.mode)).toHaveLength(1);
  await edit.tap();
  await expect(page.getByRole("textbox")).toHaveValue("Queued from the phone");
  await page.getByRole("button", { name: "Cancel editing" }).tap();
  await expect(page.getByRole("textbox")).toHaveValue("Ordinary mobile draft");
});

test("touch menu keeps draft focus with a keyboard-sized viewport and supports switching to keyboard", async ({ page }) => {
  const { calls } = await setup(page);
  const draft = "Keep the keyboard open";
  await page.setViewportSize({ width: 360, height: 430 });
  const input = page.getByRole("textbox");
  await input.fill(draft);
  // Desktop Chromium has no software keyboard. Model its blur -> viewport
  // expansion: staging retargeted the release's mousedown outside the anchor.
  await page.exposeFunction("dismissTestKeyboard", () => page.setViewportSize({ width: 360, height: 780 }));
  await input.evaluate(el => el.addEventListener("blur", () => { void (window as any).dismissTestKeyboard(); }, { once: true }));
  await input.focus();
  await touchHold(page, page.getByRole("button", { name: "Send now", exact: true }));
  await expect(page.getByRole("radiogroup", { name: "Message delivery mode" })).toBeVisible();
  await expect(input).toBeFocused();
  await expect(input).toHaveValue(draft);
  expect(calls).toHaveLength(0);
  await page.getByRole("radio", { name: "Queue", exact: true }).tap();
  const queue = page.getByRole("button", { name: "Add to queue" });
  await expect(queue).toBeVisible();
  // Switching from touch to keyboard must still move focus into the options.
  await expect(page.getByRole("radiogroup", { name: "Message delivery mode" })).toBeHidden();
  await queue.focus();
  await queue.press("ArrowDown");
  await expect(page.getByRole("radio", { name: "Queue", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(queue).toBeFocused();
  expect(calls).toHaveLength(0);
});

test("finishing the mode menu exit does not steal focus from a resumed draft", async ({ page }) => {
  const { calls } = await setup(page, true);
  const control = page.getByRole("button", { name: "Send now", exact: true });
  await control.focus();
  await control.press("ArrowDown");
  await page.getByRole("radio", { name: "Queue", exact: true }).tap();
  const input = page.getByRole("textbox");
  await input.fill("Continue typing while the menu closes");
  await page.waitForTimeout(300);
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("Continue typing while the menu closes");
  expect(calls).toHaveLength(0);
});

for (const ancestor of [false, true]) {
  test(`scrolling ${ancestor ? "an ancestor cancels" : "a sibling preserves"} a composer long press`, async ({ page }) => {
    const { calls } = await setup(page);
    await page.getByRole("textbox").fill("Preserve this draft during scrolling");
    const control = page.getByRole("button", { name: "Send now", exact: true });
    const box = (await control.boundingBox())!;
    const session = await page.context().newCDPSession(page);
    try {
      await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
      await page.waitForTimeout(150);
      // Dispatch on the real containing shell or a separate transcript panel:
      // only scrolling that can move the held button should cancel its timer.
      await control.evaluate((element, ancestor) => {
        const target = ancestor ? element.parentElement! : document.querySelector('[data-virtuoso-scroller]')!;
        target.dispatchEvent(new Event("scroll"));
      }, ancestor);
      await page.waitForTimeout(400);
      await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await page.waitForTimeout(250);
      const menu = page.getByRole("radiogroup", { name: "Message delivery mode" });
      if (ancestor) await expect(menu).toBeHidden();
      else await expect(menu).toBeVisible();
      expect(calls).toHaveLength(0);
      await expect(page.getByRole("textbox")).toHaveValue("Preserve this draft during scrolling");
    } finally { await session.detach(); }
  });
}
