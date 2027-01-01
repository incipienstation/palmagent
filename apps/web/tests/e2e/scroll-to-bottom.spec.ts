import { test, expect, type Page } from "@playwright/test";
import { tasks } from "../fixtures.mjs";
import { installScopedStream, open, send, event, viewport, expectBottom } from "./_session-stream";

test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => installScopedStream(page));
const button = (page: Page) => page.getByRole("button", { name: "Scroll to bottom", exact: true });

async function longConversation(page: Page) {
  await open(page, "t-idle-rich");
  await send(page, "t-idle-rich", { type: "tasks", tasks: [], historyThrough: 0 });
  await event(page, "t-idle-rich", 1, "Reading a long conversation\n\n".repeat(100));
  await expectBottom(page);
  await expect(button(page)).toBeHidden();
}

async function readAbove(page: Page, distance = 450) {
  const bounds = await viewport(page).boundingBox();
  await page.mouse.move(bounds!.x + bounds!.width / 2, bounds!.y + bounds!.height / 2);
  await page.mouse.wheel(0, -distance);
  await expect(button(page)).toBeVisible();
  // Wait for native wheel scrolling to finish before recording the reading position.
  await expect.poll(() => viewport(page).evaluate(async el => {
    const top = el.scrollTop;
    for (let i = 0; i < 4; i++) await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    return Math.abs(el.scrollTop - top);
  })).toBeLessThanOrEqual(1);
  await expect(button(page)).toHaveCSS("opacity", "1");
  await expect(button(page)).toHaveCSS("pointer-events", "auto");
}

test("selecting a reply keeps the reading position through live output and a drag above the composer", async ({ page }) => {
  await longConversation(page);
  const pane = viewport(page);
  const { top, inset } = await pane.evaluate(el => ({ top: el.scrollTop, inset: getComputedStyle(el).scrollPaddingBottom }));
  const line = (await page.getByText("Reading a long conversation", { exact: true }).nth(-5).boundingBox())!;
  await page.mouse.move(line.x + 5, line.y + line.height / 2);
  await page.mouse.down();
  await page.mouse.move(line.x + 100, line.y + line.height / 2, { steps: 4 });
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toContain("Reading");

  await event(page, "t-idle-rich", 2, "New output during selection\n\n".repeat(12));
  await expect(button(page)).toBeVisible();
  const composer = (await page.getByRole("group", { name: "Message composer", exact: true }).boundingBox())!;
  await page.mouse.move(line.x + 100, composer.y - 12, { steps: 6 });
  // Give native drag autoscroll a chance to run while the pointer is stationary.
  const position = await pane.evaluate(async el => {
    for (let i = 0; i < 4; i++) await new Promise(resolve => requestAnimationFrame(resolve));
    return el.scrollTop;
  });
  // Drag back to the original line. The endpoint should still track the pointer.
  await page.mouse.move(line.x + 100, line.y + line.height / 2, { steps: 4 });
  await page.mouse.up();
  expect(position).toBe(top);
  expect(await page.evaluate(() => window.getSelection()?.toString())).toMatch(/^Reading[^\n]*$/);
  await page.evaluate(() => window.getSelection()?.removeAllRanges());
  await expect(pane).toHaveCSS("scroll-padding-bottom", inset);
  await button(page).click();
  await expectBottom(page);
});

test("returning to latest preserves the draft and resumes streaming follow", async ({ page }) => {
  await longConversation(page);
  const input = page.getByRole("textbox", { name: "Message", exact: true });
  await input.fill("My unfinished draft");
  await readAbove(page);
  const top = await viewport(page).evaluate(el => el.scrollTop);
  await event(page, "t-idle-rich", 2, "New output while reading\n\n".repeat(12));
  await expect(page.getByText("New output while reading", { exact: true })).toHaveCount(12);
  await expect.poll(() => viewport(page).evaluate(el => el.scrollTop)).toBe(top);
  await expect(button(page)).toHaveCSS("opacity", "1");
  await button(page).click();
  await expectBottom(page);
  await expect(button(page)).toBeHidden();
  await expect(input).toHaveValue("My unfinished draft");
  await expect(input).toBeFocused();
  await event(page, "t-idle-rich", 3, "Continuing at the bottom\n\n".repeat(12));
  await expectBottom(page);
  await expect(button(page)).toBeHidden();
  // A scroll position at the end can still leave the last line behind a growing draft.
  await input.fill("Multiline draft\n".repeat(8));
  const last = page.getByText("Continuing at the bottom", { exact: true }).last();
  await expect.poll(async () => {
    const line = (await last.boundingBox())!;
    const composer = (await page.getByRole("group", { name: "Message composer", exact: true }).boundingBox())!;
    return line.y + line.height <= composer.y;
  }).toBe(true);
});

test("the latest reply stays readable with an attachment and queued prompts above the keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await longConversation(page);
  const editor = page.getByRole("textbox", { name: "Message", exact: true });
  const draft = "좁은 화면에서도 마지막 답변과 입력 중인 문장이 보여야 합니다.\n".repeat(5);
  await page.getByLabel("Attach photos", { exact: true }).setInputFiles("public/icon-192.png");
  await expect(page.getByAltText("attachment 1")).toBeVisible();
  await editor.fill(draft);
  const messages = ["First", "Second"].map((text, i) => ({ id: String(i), version: 1, mode: "queue", status: "queued", text }));
  await send(page, "t-idle-rich", { type: "tasks", tasks: [{ ...tasks.find(t => t.taskId === "t-idle-rich"),
    messageQueue: { revision: 2, paused: false, runId: null, messages } }] });
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport, "height", { configurable: true, value: 435 });
    window.visualViewport!.dispatchEvent(new Event("resize"));
  });
  const queue = page.getByRole("button", { name: /Queue · 2/ });
  await expect(queue).toHaveAttribute("aria-expanded", "false");
  await expectBottom(page);
  await expect.poll(async () => {
    const header = (await page.locator("header").first().boundingBox())!;
    const reply = (await page.getByText("Reading a long conversation", { exact: true }).last().boundingBox())!;
    return reply.y >= header.y + header.height && reply.y + reply.height <= (await queue.boundingBox())!.y;
  }).toBe(true);
  await expect(editor).toBeFocused();
  await queue.tap();
  await expect(page.getByRole("button", { name: "Actions for queued message 2" })).toBeVisible();
  await expect(editor).toHaveValue(draft);
});

test("switching mobile tabs resumes the conversation draft and reading position", async ({ page }) => {
  await longConversation(page);
  const input = page.getByRole("textbox", { name: "Message", exact: true });
  await input.fill("Unfinished reply");
  await readAbove(page);
  const top = await viewport(page).evaluate(el => el.scrollTop);
  const tabs = page.getByRole("navigation", { name: "Quick navigation" });
  const tasksTab = tabs.getByRole("button", { name: "Tasks", exact: true });
  await tabs.getByRole("button", { name: "Open Spaces" }).tap();
  await expect(page.getByRole("searchbox", { name: "Search Spaces" })).toBeVisible();
  await tasksTab.tap();
  await expect(input).toHaveValue("Unfinished reply");
  await expect(button(page)).toBeVisible();
  await expect.poll(() => viewport(page).evaluate(el => el.scrollTop)).toBe(top);
  await tasksTab.tap();
  await expect(page.getByRole("searchbox", { name: "Search tasks" })).toBeVisible();
});

test("a pending bottom scroll notification does not cancel upward reading", async ({ page }) => {
  await longConversation(page);
  await viewport(page).evaluate(el => {
    // A layout/follow notification can arrive after wheel input but before the
    // browser applies that wheel's movement, while the pane is still at bottom.
    el.dispatchEvent(new WheelEvent("wheel", { deltaY: -450 }));
    el.dispatchEvent(new Event("scroll"));
    el.scrollTop -= 450;
  });
  await expect(button(page)).toBeVisible();
  const top = await viewport(page).evaluate(el => el.scrollTop);
  await event(page, "t-idle-rich", 2, "New output must not reclaim the reader's position");
  await expect.poll(() => viewport(page).evaluate(el => el.scrollTop)).toBe(top);
  await button(page).click();
  await expectBottom(page);
});

test("keyboard activation supports reduced motion without focusing the composer", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await longConversation(page);
  await readAbove(page);
  await expect(button(page)).toHaveCSS("transition-property", "none");
  await button(page).focus();
  await page.keyboard.press("Enter");
  await expectBottom(page);
  await expect(button(page)).toBeHidden();
  await expect(page.getByRole("textbox", { name: "Message", exact: true })).not.toBeFocused();
  await expect(viewport(page)).toBeFocused();
});

test("upward input interrupts the short return animation", async ({ page }) => {
  await longConversation(page);
  await readAbove(page, 220);
  // Trigger input in the next animation frame, before the 180ms return finishes.
  const top = await button(page).evaluate(el => new Promise<number>(resolve => {
    (el as HTMLButtonElement).click();
    requestAnimationFrame(() => {
      const transcript = document.querySelector<HTMLElement>('[aria-label="Session transcript"]')!;
      transcript.dispatchEvent(new WheelEvent("wheel", { deltaY: -200 }));
      // Capture after cancellation, not while the first animation frame is
      // still queued: that frame is allowed to advance before the input.
      resolve(transcript.scrollTop);
    });
  }));
  await expect(button(page)).toBeVisible();
  await event(page, "t-idle-rich", 2, "Output after interruption\n\n".repeat(8));
  await expect(page.getByText("Output after interruption", { exact: true })).toHaveCount(8);
  await expect.poll(() => viewport(page).evaluate(el => el.scrollTop)).toBe(top);
  await button(page).click();
  await expectBottom(page);
});

test("a pending approval can be reached without moving the reader when it arrives", async ({ page }) => {
  await longConversation(page);
  await readAbove(page, 900);
  const top = await viewport(page).evaluate(el => el.scrollTop);
  const task = tasks.find(task => task.taskId === "t-idle-rich")!;
  const request = { requestId: "pending", tool: "bash", input: { command: "pwd" } };
  await send(page, task.taskId, { type: "tasks", tasks: [{ ...task, status: "awaiting_approval", pendingApproval: request }] });
  const jump = page.getByRole("button", { name: "View approval request" });
  await expect(jump).toBeVisible();
  expect(await viewport(page).evaluate(el => el.scrollTop)).toBe(top);
  await jump.click();
  await expect(page.getByRole("button", { name: "Allow once" })).toBeInViewport();
  await expect(jump).toBeHidden();
});
