import { test, expect } from "@playwright/test";
import { installInbox, send } from "./_inbox-stream";
import { tasks } from "../fixtures.mjs";
import { assertViewportLocked, captureForReview } from "./_helpers";

test("drawer routes share the inbox stream and retain the new-task draft", async ({ page }) => {
  let streams = 0;
  page.on("request", request => { if (new URL(request.url()).searchParams.get("snapshots") === "1") streams++; });
  await page.goto("/");
  await expect(page.getByText("Wire the web QA harness", { exact: true })).toBeVisible();
  const menu = page.getByRole("button", { name: "Open navigation" });
  await menu.click();
  const navigation = page.getByRole("navigation", { name: "Main navigation" });
  await expect(navigation.getByRole("button", { name: "Tasks", exact: true })).toHaveAttribute("aria-current", "page");
  await navigation.getByRole("button", { name: "Agents", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Agents", exact: true })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await menu.click();
  await navigation.getByRole("button", { name: "Routines", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Routines", exact: true })).toBeVisible();
  await menu.click();
  await page.getByRole("button", { name: "New task", exact: true }).click();
  await page.getByRole("textbox", { name: "Prompt", exact: true }).fill("Keep this mobile draft");
  await page.getByLabel("Attach photos", { exact: true }).setInputFiles({
    name: "draft.png", mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64"),
  });
  await expect(page.getByAltText("attachment 1")).toBeVisible();
  await menu.click();
  const search = page.getByRole("searchbox", { name: "Search sessions", exact: true });
  await search.fill("web QA harness");
  await expect(page.getByRole("region", { name: "Results" })).toBeVisible();
  await search.press("Enter");
  await expect(page).toHaveURL(/#\/task\/t-idle-rich$/);
  await menu.click();
  await page.getByRole("button", { name: "New task", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Prompt", exact: true })).toHaveValue("Keep this mobile draft");
  await expect(page.getByAltText("attachment 1")).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Space", exact: true })).toContainText("sample-app");
  expect(streams).toBe(1);
});

test("the drawer surfaces old unanswered tasks and distinguishes chats with the same title", async ({ page }) => {
  await installInbox(page);
  await page.goto("/");
  await expect(page.getByText("Wire the web QA harness", { exact: true })).toBeVisible();
  const question = tasks.find(task => task.taskId === "t-input")!;
  const done = tasks.find(task => task.taskId === "t-idle-rich")!;
  const recent = Array.from({ length: 22 }, (_, index) => ({
    ...done, taskId: "change-" + index, lastActivityAt: question.lastActivityAt + 22 - index,
    title: index < 2 ? "Review deployment" : "Change " + index, repoId: index === 1 ? "repo-infra" : done.repoId,
  }));
  await send(page, { type: "tasks", tasks: [question, ...recent] });
  await page.getByRole("button", { name: "Open navigation" }).click();
  const drawer = page.getByRole("dialog");
  await expect(drawer.getByRole("region", { name: "Needs you" }).getByText(question.title!)).toBeVisible();
  await expect(drawer.getByText(question.title!)).toHaveCount(1);
  await expect(drawer.getByRole("button", { name: /Review deployment.*sample-app/ })).toBeVisible();
  await expect(drawer.getByRole("button", { name: /Review deployment.*infra-tools/ })).toBeVisible();
  await send(page, { type: "tasks", tasks: [{ ...question, pinnedAt: 1, updatedAt: Date.now() }, ...recent] });
  await expect(drawer.getByRole("region", { name: "Needs you" }).getByRole("button", { name: question.title! })).toHaveAccessibleDescription(/Pinned/);
  await expect(drawer.getByText(question.title!)).toHaveCount(1);
});

test("drawer closes with Escape and scrim, restores focus, and opens Spaces on a narrow phone", async ({ page }) => {
  const width = 320;
  await page.setViewportSize({ width, height: 780 });
  await page.goto("/?__theme=light");
  const menu = page.getByRole("button", { name: "Open navigation" });
  await menu.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await assertViewportLocked(page);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(menu).toBeFocused();
  await menu.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.mouse.click(width - 5, 180);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(menu).toBeFocused();
  await menu.click();
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name: "Spaces", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Spaces", exact: true, level: 1 })).toBeVisible();
  await page.getByRole("searchbox", { name: "Search Spaces" }).fill("palmagent");
  await assertViewportLocked(page);
  await menu.click();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Settings", exact: true })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Appearance", exact: true })).toBeVisible();
  await assertViewportLocked(page);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(menu).toBeFocused();
});

test("drawer actions remain reachable in a short landscape viewport", async ({ page }) => {
  const height = 320;
  await page.setViewportSize({ width: 640, height });
  await page.goto("/");
  await page.getByRole("button", { name: "Open navigation" }).click();
  const dialog = page.getByRole("dialog");
  for (const name of ["Close navigation", "New task", "Settings"]) {
    const button = dialog.getByRole("button", { name, exact: true });
    const bounds = (await button.boundingBox())!;
    expect(bounds.y).toBeGreaterThanOrEqual(0);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(height);
    expect(bounds.height).toBeGreaterThanOrEqual(44);
  }
  const viewport = dialog.locator('[data-radix-scroll-area-viewport]');
  await viewport.evaluate(el => { el.scrollTop = el.scrollHeight; });
  expect(await viewport.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  await expect(dialog.getByRole("button", { name: "Settings", exact: true })).toBeInViewport({ ratio: 1 });
  await assertViewportLocked(page);
});


test.describe("desktop navigation", () => {
  test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false });

  test("docked conversation stays interactive and collapse survives routes and reload", async ({ page }) => {
    let streams = 0;
    page.on("request", request => { if (new URL(request.url()).searchParams.get("snapshots") === "1") streams++; });
    await page.goto("/#/task/t-idle-rich");
    const sidebar = page.getByRole("complementary", { name: "Space navigation" });
    const message = page.getByRole("textbox", { name: "Message", exact: true });
    await expect(sidebar).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "New task", exact: true })).toHaveCount(1);
    await message.fill("Keep this desktop draft");
    const original = await message.elementHandle();
    const bounds = (await message.boundingBox())!;
    const rail = (await sidebar.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(rail.x + rail.width);
    expect(bounds.width).toBeLessThanOrEqual(720);
    const actions = (await page.getByRole("button", { name: "Task actions", exact: true }).boundingBox())!;
    expect(actions.x).toBeGreaterThan(bounds.x + bounds.width / 2);
    await captureForReview(page, "desktop-navigation-open.png");
    await sidebar.getByRole("button", { name: "Collapse navigation" }).click();
    const menu = sidebar.getByRole("button", { name: "Open navigation" });
    const sessions = sidebar.getByRole("searchbox", { name: "Search sessions" });
    await expect(menu).toBeFocused();
    await expect(sessions).toHaveCount(0);
    await expect(sidebar.getByRole("button", { name: "Tasks", exact: true })).toHaveAttribute("aria-current", "page");
    await expect(sidebar.getByRole("button", { name: "Settings" })).toBeInViewport();
    expect((await sidebar.boundingBox())!.width).toBeLessThan(rail.width);
    await captureForReview(page, "desktop-navigation-collapsed.png");
    await expect(page.getByRole("button", { name: "New task", exact: true })).toBeVisible();
    await menu.press("Enter");
    await expect(sidebar.getByRole("button", { name: "Collapse navigation" })).toBeFocused();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await message.evaluate((el, old) => el === old, original)).toBe(true);
    await expect(message).toHaveValue("Keep this desktop draft");
    await sidebar.getByRole("button", { name: "Agents", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Agents", exact: true })).toBeVisible();
    await expect(sidebar).toBeVisible();
    await expect(sidebar.getByRole("button", { name: "Wire the web QA harness", exact: true })).toHaveCount(0);
    await sidebar.getByRole("button", { name: "Codex", exact: true }).click();
    const installations = page.getByRole("button", { name: /Host installation/ });
    await expect(installations).toHaveCount(1);
    await sidebar.getByRole("button", { name: "Collapse navigation" }).click();
    await expect(installations).toHaveCount(1);
    await page.getByRole("button", { name: "All agents" }).click();
    await expect(installations.nth(1)).toBeVisible();
    await menu.click();
    await sidebar.getByRole("button", { name: "Tasks", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Prompt", exact: true })).toBeVisible();
    await expect(page.getByTestId("inbox-content")).toHaveCount(0);
    await sidebar.getByRole("button", { name: "Wire the web QA harness", exact: true }).click();
    await expect(message).toHaveValue("Keep this desktop draft");
    expect(streams).toBe(1);
    await sidebar.getByRole("button", { name: "Collapse navigation" }).click();
    await page.reload();
    await expect(menu).toBeVisible();
    await expect(sessions).toHaveCount(0);
    await sidebar.getByRole("button", { name: "Agents", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Agents", exact: true })).toBeVisible();
    await expect(menu).toBeVisible();
    await sidebar.getByRole("button", { name: "Tasks", exact: true }).click();
    await menu.click();
    await page.reload();
    await expect(sessions).toBeVisible();
    await assertViewportLocked(page);
    await page.setViewportSize({ width: 1024, height: 320 });
    for (const name of ["Collapse navigation", "New task", "Settings"]) {
      await expect(sidebar.getByRole("button", { name, exact: true })).toBeInViewport({ ratio: 1 });
    }
    await assertViewportLocked(page);
  });

  test("desktop home keeps drafts in their Space when switching between sessions and All tasks", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("pref:dispatch-repo", "repo-infra"));
    await page.goto("/");
    const sidebar = page.getByRole("complementary", { name: "Space navigation" });
    const prompt = page.getByRole("textbox", { name: "Prompt", exact: true });
    const space = page.getByRole("combobox", { name: "Space", exact: true });
    await expect(space).toContainText("infra-tools");
    await prompt.fill("Keep the infrastructure draft");
    await page.setViewportSize({ width: 390, height: 800 });
    await expect(prompt).toHaveValue("Keep the infrastructure draft");
    await page.setViewportSize({ width: 1440, height: 900 });
    await sidebar.getByRole("button", { name: "Wire the web QA harness", exact: true }).click();
    await sidebar.getByRole("button", { name: "New task", exact: true }).click();
    await expect(space).toContainText("sample-app");
    await expect(prompt).toHaveValue("");
    await prompt.fill("Keep the app draft");
    await page.getByRole("button", { name: "All tasks", exact: true }).click();
    await expect(sidebar.getByRole("searchbox")).toHaveCount(0);
    await page.getByRole("searchbox", { name: "Search tasks" }).fill("codex");
    await expect(page.getByTestId("inbox-content").getByRole("button", { name: /^Actions for / }).first()).toBeVisible();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(prompt).toHaveValue("Keep the app draft");
    const sessions = sidebar.getByRole("searchbox");
    await sessions.fill("Old finished task");
    await expect(sidebar.getByText("No matching sessions")).toBeVisible();
    await sidebar.getByRole("button", { name: "Search all tasks" }).click();
    await expect(page.getByRole("searchbox", { name: "Search tasks" })).toHaveValue("Old finished task");
    await expect(page.getByText("Old finished task", { exact: true })).toBeVisible();
    await page.goBack();
    await expect(sessions).toHaveValue("Old finished task");
    await sessions.press("Escape");
    await page.getByRole("button", { name: "All tasks", exact: true }).click();
    await expect(page.getByRole("searchbox", { name: "Search tasks" })).toHaveValue("codex");
  });

  test("desktop search reaches older sessions by keyboard without losing the current draft", async ({ page }) => {
    await installInbox(page);
    await page.goto("/");
    const dock = page.getByRole("complementary", { name: "Space navigation" });
    await expect(dock.getByRole("button", { name: "Wire the web QA harness" })).toBeVisible();
    const waiting = { ...tasks.find(task => task.taskId === "t-input")!, pinnedAt: 1 };
    const working = { ...tasks.find(task => task.taskId === "t-run")!, pinnedAt: 2 };
    await send(page, { type: "tasks", tasks: [waiting, working] });
    const pins = dock.getByRole("region", { name: "Pinned", exact: true });
    await expect(dock.getByRole("region", { name: "Needs you" }).getByText(waiting.title!)).toBeVisible();
    await expect(pins.getByText(waiting.title!)).toHaveCount(0);
    await expect(pins.getByRole("button", { name: working.title! })).toHaveAccessibleDescription(/Working/);
    await send(page, { type: "tasks", tasks: [{ ...waiting, status: "idle" }, working] });
    await expect(pins.getByRole("button", { name: waiting.title!, exact: true })).toBeVisible();
    // Place a known session beyond the initial list and one archived match beside it.
    const older = tasks.find(task => task.taskId === "t-run")!;
    const newer = Array.from({ length: 48 }, (_, index) => ({
      ...older, taskId: "newer-" + index, title: "Another session " + index, prompt: "Unrelated work", lastActivityAt: older.lastActivityAt + index + 1,
    }));
    await send(page, { type: "tasks", tasks: [...newer, ...tasks, { ...older, taskId: "hidden", status: "archived" }] });
    await expect(dock.getByRole("button", { name: "Show more" })).toBeVisible();
    await expect(dock.getByRole("button", { name: older.title!, exact: true })).toHaveCount(0);
    await expect(dock.getByRole("button", { name: "Scaffold a new settings screen" })).toBeVisible();
    await page.goto("/#/task/t-idle-rich");
    const message = page.getByRole("textbox", { name: "Message", exact: true });
    await message.fill("Keep this draft");
    const search = dock.getByRole("searchbox", { name: "Search sessions" });
    await search.fill("Another session");
    await dock.getByRole("button", { name: "Show more" }).click();
    const viewport = dock.locator("[data-radix-scroll-area-viewport]").last();
    await viewport.evaluate(el => { el.scrollTop = 500; });
    await expect(dock.getByText("Another session 0", { exact: true })).toBeVisible();
    await dock.getByRole("button", { name: "Collapse navigation" }).click();
    await message.press("Control+k");
    await expect(search).toHaveValue("Another session");
    await expect.poll(() => viewport.evaluate(el => el.scrollTop)).toBe(500);
    await search.press("Escape");
    await expect(message).toBeFocused();
    await expect(search).toHaveCount(0);
    await page.getByRole("button", { name: "Open navigation" }).click();
    await message.press("Control+k");
    await expect(search).toBeFocused();
    await search.fill("misbehaving subscriber");
    const result = dock.getByRole("button", { name: older.title!, exact: true });
    await search.press("ArrowDown");
    await expect(result).toBeFocused();
    await result.press("Enter");
    await expect(page).toHaveURL(/#\/task\/t-run$/);
    await expect(result).toHaveAttribute("aria-current", "page");
    await expect(message).toBeFocused();
    await dock.getByRole("button", { name: "Collapse navigation" }).click();
    await message.press("Control+k");
    await search.fill("QA harness");
    await search.press("Enter");
    await expect(search).toHaveCount(0);
    await expect(message).toBeFocused();
    await expect(message).toHaveValue("Keep this draft");
  });

  test("resizing dismisses the mobile modal and retains the desktop preference and input", async ({ page }) => {
    await page.goto("/#/task/t-idle-rich");
    const sidebar = page.getByRole("complementary", { name: "Space navigation" });
    const menu = page.getByRole("button", { name: "Open navigation" });
    const message = page.getByRole("textbox", { name: "Message", exact: true });
    const draft = "Keep draft while resizing";
    await message.fill(draft);
    const original = await message.elementHandle();
    await sidebar.getByRole("button", { name: "Collapse navigation" }).click();
    await page.setViewportSize({ width: 767, height: 900 });
    await menu.click();
    await expect(page.getByRole("dialog", { name: "Palmagent", exact: true })).toBeVisible();
    await page.setViewportSize({ width: 768, height: 900 });
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(sidebar.getByRole("button", { name: "Open navigation" })).toBeFocused();
    await expect(sidebar.getByRole("searchbox")).toHaveCount(0);
    await expect(message).toHaveValue(draft);
    await message.press("End");
    await message.pressSequentially(" and editing");
    await menu.click();
    await expect(sidebar).toBeVisible();
    await assertViewportLocked(page);
    await page.setViewportSize({ width: 360, height: 780 });
    await expect(menu).toBeFocused();
    await menu.click();
    await captureForReview(page, "mobile-navigation-overlay.png");
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(sidebar.getByRole("button", { name: "Collapse navigation" })).toBeFocused();
    await expect(message).toHaveValue(`${draft} and editing`);
    expect(await message.evaluate((el, old) => el === old, original)).toBe(true);
    await message.focus();
    await page.keyboard.type("!");
    await expect(message).toHaveValue(`${draft} and editing!`);
    await page.setViewportSize({ width: 360, height: 780 });
    await expect(message).toBeFocused();
    // The viewport bridge updates its height on the next animation frame.
    await expect(page.locator("html")).toHaveCSS("--app-height", "780px");
    await assertViewportLocked(page);
    await menu.click();
    await page.getByRole("dialog", { name: "Palmagent", exact: true }).getByRole("button", { name: "Settings", exact: true }).click();
    await page.setViewportSize({ width: 1440, height: 900 });
    const settings = page.getByRole("dialog", { name: "Settings", exact: true });
    await expect(settings).toBeVisible();
    await settings.getByRole("button", { name: "Close settings" }).click();
    await expect(settings).toHaveCount(0);
    await expect(sidebar.getByRole("button", { name: "Collapse navigation" })).toBeFocused();
  });
});
