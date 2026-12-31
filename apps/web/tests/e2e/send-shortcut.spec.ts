import { test, expect, type Page } from "@playwright/test";
import { tasks } from "../fixtures.mjs";

test.use({ viewport: { width: 1280, height: 900 }, isMobile: false, hasTouch: false, serviceWorkers: "block" });

async function settings(page: Page) {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  return page.getByRole("combobox", { name: "Send message with" });
}

for (const route of ["new", "task/t-idle-rich"] as const) {
  const path = route === "new" ? "/api/tasks" : "/api/tasks/t-idle-rich/messages";
  const label = route === "new" ? "Prompt" : "Message";

  // Both forms use the shared shortcut handler; cover each modifier on one form.
  const key = route === "new" ? "Control+Enter" : "Meta+Enter";
  test(`${key} submits ${route} and preserves a failed draft`, async ({ page }) => {
    // Exercise fallback through a real submission as well as the advertised keys.
    if (route === "new") await page.addInitScript(() => localStorage.setItem("pref:send-shortcut", "unknown"));
    const calls: Record<string, unknown>[] = [];
    await page.route(`**${path}`, async r => {
      calls.push(r.request().postDataJSON());
      await r.fulfill({ status: 400, json: { error: "Try again" } });
    });
    await page.goto(`/#/${route === "new" ? "new/space/repo-app" : route}`);
    const input = page.getByRole("textbox", { name: label, exact: true });
    await expect(input).toHaveAttribute("aria-keyshortcuts", "Meta+Enter Control+Enter");
    await input.fill("Review this");
    await input.press("Enter");
    await input.press("Shift+Enter");
    await expect(input).toHaveValue("Review this\n\n");
    expect(calls).toHaveLength(0);
    await input.press(key);
    await expect.poll(() => calls.length).toBe(1);
    expect(calls[0][route === "new" ? "prompt" : "text"]).toBe("Review this");
    if (route === "new") await page.getByRole("button", { name: "Edit message", exact: true }).click();
    await expect(input).toBeEnabled();
    await expect(input).toHaveValue("Review this\n\n");
  });

  test(`Enter preference immediately applies to ${route}${route === "new" ? " and survives reload" : ""}`, async ({ page }) => {
    const calls: unknown[] = [];
    await page.route(`**${path}`, async r => {
      calls.push(r.request().postDataJSON());
      await r.fulfill({ status: 400, json: { error: "Try again" } });
    });
    await page.goto(`/#/${route === "new" ? "new/space/repo-app" : route}`);
    const input = page.getByRole("textbox", { name: label, exact: true });
    await input.fill("Keep this draft");
    const options = await settings(page);
    await expect(options).toContainText("Cmd/Ctrl + Enter");
    await options.click();
    await page.getByRole("option", { name: "Enter", exact: true }).click();
    await expect(options).toContainText("Enter");
    await page.getByRole("button", { name: "Close settings" }).click();
    await input.press("Shift+Enter");
    await expect(input).toHaveValue("Keep this draft\n");
    expect(calls).toHaveLength(0);
    await input.press("Enter");
    await expect.poll(() => calls.length).toBe(1);
    if (route === "new") await page.getByRole("button", { name: "Edit message", exact: true }).click();
    await expect(input).toBeEnabled();
    await expect(input).toHaveValue("Keep this draft\n");
    // Persistence belongs to the shared preference; live application is checked on both forms.
    if (route !== "new") return;
    await page.reload();
    await expect(input).toHaveAttribute("aria-keyshortcuts", "Enter Meta+Enter Control+Enter");
    await input.fill("After reload");
    await input.press("Enter");
    await expect.poll(() => calls.length).toBe(2);
    await page.getByRole("button", { name: "Edit message", exact: true }).click();
    await expect(input).toBeEnabled();
    const restored = await settings(page);
    await expect(restored).toHaveText(/Enter$/);
    await restored.click();
    await expect(page.getByRole("option", { name: "Enter", exact: true })).toHaveAttribute("aria-selected", "true");
    await page.getByRole("option", { name: "Cmd/Ctrl + Enter", exact: true }).click();
    await page.getByRole("button", { name: "Close settings" }).click();
    // Failed optimistic sends restore the value, not the previous caret position.
    await input.press("End");
    await input.press("Enter");
    await expect(input).toHaveValue("After reload\n");
    expect(calls).toHaveLength(2);
  });
}

test("Enter protects composition, empty drafts, modified newlines and held keys", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("pref:send-shortcut", "enter"));
  const prompts: string[] = [];
  await page.route("**/api/tasks", async r => {
    prompts.push(r.request().postDataJSON().prompt);
    await r.fulfill({ status: 400, json: { error: "Try again" } });
  });
  await page.goto("/#/new/space/repo-app");
  const input = page.getByRole("textbox", { name: "Prompt", exact: true });
  await input.fill("   ");
  await input.press("Enter");
  await input.fill("한글");
  await input.dispatchEvent("compositionstart");
  await input.press("Enter");
  await input.press("Control+Enter");
  await input.dispatchEvent("compositionend", { data: "한글" });
  await input.dispatchEvent("keydown", { key: "Enter", ctrlKey: true, isComposing: true });
  await input.dispatchEvent("keydown", { key: "Enter", ctrlKey: true, keyCode: 229 });
  await input.dispatchEvent("keydown", { key: "Enter", ctrlKey: true, repeat: true });
  await input.press("Control+Shift+Enter");
  await input.press("Alt+Enter");
  await input.fill("완성");
  await input.press("Enter");
  await expect.poll(() => prompts).toEqual(["완성"]);
});

test("desktop send keeps focus from the first message through a follow-up and list navigation", async ({ page }) => {
  const task = tasks.find(task => task.taskId === "t-run")!;
  await page.route("**/api/tasks", route => route.request().method() === "POST"
    ? route.fulfill({ status: 201, json: { task } }) : route.continue());
  await page.route("**/api/tasks/t-run/messages", route => route.fulfill({
    json: { revision: 2, paused: false, messages: [] },
  }));
  await page.goto("/#/new/space/repo-app");
  await page.getByRole("textbox", { name: "Prompt", exact: true }).fill("First message");
  await page.getByRole("button", { name: "Send now", exact: true }).click();
  const input = page.getByRole("textbox", { name: "Message", exact: true });
  await expect(input).toBeFocused();
  await expect(input).toBeEditable();
  await page.keyboard.type("Follow up");
  await expect(input).toHaveValue("Follow up");
  await page.keyboard.press("Control+Enter");
  await expect(input).toHaveValue("");
  await expect(input).toBeEditable();
  await expect(input).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  const dock = page.getByRole("complementary", { name: "Space navigation" });
  await expect(dock.getByRole("button", { name: task.title!, exact: true })).toBeFocused();
});

test("shortcut sends image-only messages once while a request is pending", async ({ page }) => {
  const input = page.getByRole("textbox", { name: "Message", exact: true });
  let sends = 0;
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/tasks/t-idle-rich/messages", async r => {
    sends++;
    expect(r.request().postDataJSON().images).toHaveLength(1);
    await held;
    await r.fulfill({ status: 503, json: { error: "Try again" } });
  });
  try {
    await page.goto("/#/task/t-idle-rich");
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Add attachments" }).click();
    await page.getByRole("menuitem", { name: "Photos" }).click();
    await (await chooser).setFiles({ name: "image.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64") });
    await expect(page.getByAltText("attachment 1")).toBeVisible();
    await input.press("Control+Enter");
    await expect(input).toBeFocused();
    await expect(input).not.toBeEditable();
    await expect.poll(() => sends).toBe(1);
    await page.keyboard.press("Control+Enter");
    expect(sends).toBe(1);
  } finally { release(); }
  await expect(input).toBeEditable();
  await expect(input).toBeFocused();
  await expect(page.getByAltText("attachment 1")).toBeVisible();
});
