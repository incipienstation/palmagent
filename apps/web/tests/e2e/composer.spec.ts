import { test, expect, type Locator } from "@playwright/test";
import { assertViewportLocked, expectKeyboardClearance } from "./_helpers";

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64");

async function onScreen(control: Locator) {
  await expect(control).toBeInViewport({ ratio: 1 });
  await expect.poll(() => control.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  }), { message: "control is hittable after layout and overlay transitions settle" }).toBe(true);
}

test("copying a transcript selection past the composer excludes its placeholder and draft", async ({ page }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/#/task/t-idle-interrupted");
  const message = page.getByText(/^Add a 5-field cron parser/);
  await expect(message).toBeVisible();
  await expect(page.getByText("Loading conversation…")).toBeHidden();
  const input = page.getByRole("textbox", { name: "Message", exact: true });
  const copy = async () => {
    await page.keyboard.press("Control+c");
    return page.evaluate(async () => (await navigator.clipboard.readText()).trim());
  };

  for (const draft of ["", "Unsent draft"]) {
    await input.fill(draft);
    await input.blur();
    await message.evaluate((start, editor) => {
      const range = document.createRange();
      range.setStart(start, 0);
      range.setEndAfter(editor);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
    }, (await input.elementHandle())!);
    await expect.poll(() => input.evaluate(el => window.getSelection()!.getRangeAt(0).intersectsNode(el))).toBe(false);
    // Chromium can include native textarea content that Selection.toString() omits.
    expect(await copy()).toBe(await message.innerText());
  }

  await input.press("Control+a");
  expect(await copy()).toBe("Unsent draft");
});

test("narrow tasks keep the toolbar below the input and new chats reveal it on focus", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 });
  for (const route of ["new/space/repo-app", "task/t-run", "task/t-idle-interrupted"]) {
    await page.goto(`/#/${route}`);
    const composer = page.getByRole("group", { name: "Message composer", exact: true });
    const input = composer.getByRole("textbox");
    const settings = composer.getByRole("button", { name: /task settings/ });
    await onScreen(input);
    const existing = route.startsWith("task/");
    await expect(settings).toBeVisible({ visible: existing });
    if (existing) {
      const usage = composer.getByRole("button", { name: "Usage details" });
      await onScreen(usage);
      const box = (await input.boundingBox())!;
      expect((await usage.boundingBox())!.y).toBeGreaterThanOrEqual(box.y + box.height);
    }
    const add = composer.getByRole("button", { name: "Add attachments" });
    await onScreen(add);
    const action = composer.getByRole("button", { name: /^(Send now|Stop)$/ });
    await expect(action).toBeInViewport({ ratio: 1 });
    await input.focus();
    await expect(settings).toBeVisible();
    await expect(input).toBeFocused();
    await input.fill("Keep this draft"); await input.blur();
    await expect(settings).toBeVisible();
    await expect(input).toHaveValue("Keep this draft");
    await input.fill("   "); await input.blur();
    await expect(settings).toBeVisible({ visible: existing });
    await expect(input).toHaveValue("   ");
    await assertViewportLocked(page);
  }
});

for (const layout of [false, true]) test(`keyboard dismissal blurs and preserves draft (${layout ? "Android" : "Safari"})`, async ({ page }) => {
  const draft = "Keep me";
  await page.goto("/#/task/t-idle-interrupted");
  const input = page.getByRole("textbox", { name: "Message", exact: true });
  const composer = page.getByRole("group", { name: "Message composer", exact: true });
  await input.fill(draft);
  const viewport = async (height: number) => page.evaluate(({ height, layout }) => {
    if (layout) Object.defineProperty(window, "innerHeight", { configurable: true, value: height });
    Object.defineProperty(window.visualViewport, "height", { configurable: true, value: height });
    window.visualViewport!.dispatchEvent(new Event("resize"));
    window.dispatchEvent(new Event("resize"));
  }, { height, layout });
  await viewport(730); await viewport(780);
  await expect(input).toBeFocused(); // Browser chrome alone must not blur.
  const tabs = page.getByRole("navigation", { name: "Quick navigation" });
  await expect(tabs).toBeVisible();
  await viewport(480);
  await expect(tabs).toBeHidden();
  await expect(input).toBeFocused();
  await expectKeyboardClearance(composer);
  await viewport(780); // Android Back can leave the textarea focused natively.
  await expect(tabs).toBeVisible();
  await expect(input).not.toBeFocused();
  await expect(input).toHaveValue(draft);
  await expect(composer.getByRole("button", { name: /task settings/ })).toBeVisible();
  await input.focus();
  await expect(input).toBeFocused(); // Physical keyboard: no occlusion required.
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport, "scale", { configurable: true, value: 2 });
    Object.defineProperty(window.visualViewport, "height", { configurable: true, value: 390 });
    window.visualViewport!.dispatchEvent(new Event("resize"));
    Object.defineProperty(window.visualViewport, "scale", { configurable: true, value: 1 });
    Object.defineProperty(window.visualViewport, "height", { configurable: true, value: 780 });
    window.visualViewport!.dispatchEvent(new Event("resize"));
  });
  await expect(input).toBeFocused();
});

test("Composer overlay scrollbar supports drag, wheel, keyboard, and editing", async ({ page }) => {
  await page.goto("/#/new/space/repo-app");
  const input = page.getByLabel("Prompt", { exact: true });
  const draft = "Keep this draft editable\n".repeat(40);
  await expect(input).toBeVisible();
  const collapsed = (await input.boundingBox())!.height;
  await input.fill(draft);
  const bar = page.getByRole("scrollbar", { name: "Scroll message" });
  await expect(bar).toBeVisible();
  await expect.poll(async () => (await input.boundingBox())!.height).toBeGreaterThan(collapsed);
  await bar.hover();
  await input.evaluate(el => { el.scrollTop = 0; });
  await expect(bar).toHaveAttribute("aria-valuenow", "0");
  const box = (await bar.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 4);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height - 2, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => input.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThanOrEqual(1);
  await expect(input).toBeFocused();
  await expect(input).toHaveValue(draft);
  await page.emulateMedia({ forcedColors: "active" });
  await bar.focus();
  await expect(bar).toBeFocused();
  await bar.press("Home");
  await expect.poll(() => input.evaluate(el => el.scrollTop)).toBe(0);
  await bar.press("PageDown");
  await expect.poll(() => input.evaluate(el => el.scrollTop / el.clientHeight)).toBeCloseTo(1, 1);
  await bar.press("End");
  await expect.poll(() => input.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThanOrEqual(1);
  await bar.press("Home");
  await expect.poll(() => input.evaluate(el => el.scrollTop)).toBe(0);
  await bar.hover();
  await page.mouse.wheel(0, 200);
  await expect.poll(() => input.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  await input.focus();
  await input.press("Control+End");
  await input.press("x");
  await input.press("Shift+Home");
  await input.press("y");
  await expect(input).toHaveValue(`${draft}y`);
  await expect.poll(() => input.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThanOrEqual(24);
  await input.fill("");
  await expect(bar).toBeHidden();
  await input.blur();
  await expect.poll(async () => (await input.boundingBox())!.height).toBe(collapsed);
  await input.fill(draft);
  await expect(bar).toBeVisible();
  await input.fill("Short draft");
  await expect(bar).toBeHidden();
  await assertViewportLocked(page);
});

test("composer controls stay reachable with a keyboard and long drafts", async ({ page }) => {
  const width = 360;
  await page.setViewportSize({ width, height: 780 });
  await page.goto("/#/new/space/repo-app");
  const prompt = page.getByLabel("Prompt", { exact: true });
  await onScreen(prompt);
  await expect(page.getByRole("button", { name: "Send now", exact: true })).toBeDisabled();
  await prompt.tap();
  await expect(prompt).toBeFocused();
  await onScreen(page.getByRole("button", { name: "Configure task settings" }));
  await prompt.blur();

  // A reduced viewport represents the space left by a software keyboard.
  await page.setViewportSize({ width, height: 480 });
  await prompt.tap();
  await onScreen(prompt);
  await prompt.fill("Review notes");
  await prompt.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(0, 6));
  await page.getByRole("combobox", { name: "Space", exact: true }).tap();
  await page.getByRole("dialog").getByRole("option", { name: "notes", exact: true }).tap();
  await expect(page).toHaveURL(/new\/space\/repo-notes/);
  await expect(prompt).toBeFocused();
  await page.keyboard.type("Edit");
  await expect(prompt).toHaveValue("Edit notes");
  await page.getByRole("button", { name: "Add attachments" }).tap();
  await onScreen(page.getByRole("menuitem", { name: "Camera" }));
  await onScreen(page.getByRole("menuitem", { name: "Photos" }));
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Configure task settings" }).tap();
  await onScreen(page.getByRole("button", { name: "Done", exact: true }));
  // IntersectionObserver rounds a fractional sheet edge even when the entire sheet fits.
  await expect.poll(() => page.getByRole("dialog").evaluate(el => {
    const rect = el.getBoundingClientRect();
    return rect.top >= 0 && rect.bottom <= innerHeight && rect.left >= 0 && rect.right <= innerWidth;
  })).toBe(true);
  await page.getByRole("button", { name: "Done", exact: true }).tap();
  // With a short keyboard viewport and larger text, the header used to cover
  // the destination when both the attachment strip and the editor were full.
  await page.setViewportSize({ width: 320, height: 780 });
  await page.getByLabel("Attach photos", { exact: true }).setInputFiles({ name: "note.png", mimeType: "image/png", buffer: png });
  await expect(page.getByAltText("attachment 1")).toBeVisible();
  await prompt.focus();
  await prompt.evaluate(el => {
    document.documentElement.style.fontSize = "20px";
    el.style.letterSpacing = "0.35em";
  });
  const draft = "긴 메시지를 입력할 때 마지막 줄과 전송 버튼을 확인합니다.\n".repeat(12).trimEnd();
  await prompt.fill(draft);
  await prompt.press("Control+End");
  const bottomGap = () => prompt.evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight);
  await expect.poll(bottomGap).toBeLessThanOrEqual(1);
  // Reproduce a late font swap that shortens the draft inside the capped field.
  const initialHeight = await prompt.evaluate(async el => {
    await document.fonts.ready;
    const height = el.scrollHeight;
    el.style.removeProperty("letter-spacing");
    return height;
  });
  await expect.poll(() => prompt.evaluate(el => el.scrollHeight)).toBeLessThan(initialHeight);
  await expect.poll(bottomGap).toBeLessThanOrEqual(1);
  const viewport = (height: number) => page.evaluate(height => {
    Object.defineProperty(window.visualViewport, "height", { configurable: true, value: height });
    window.visualViewport!.dispatchEvent(new Event("resize"));
  }, height);
  // Opening the keyboard must keep the last line visible even before the next edit.
  await viewport(372);
  await expect.poll(bottomGap).toBeLessThanOrEqual(1);
  await prompt.press("Shift+Enter");
  await prompt.press("5");
  // The native caret can be visible while the edge fade still clips its line.
  await expect.poll(bottomGap).toBeLessThanOrEqual(1);
  const space = page.getByRole("combobox", { name: "Space", exact: true });
  await expect.poll(async () => {
    const header = (await page.locator("header").boundingBox())!;
    return (await space.boundingBox())!.y - header.y - header.height;
  }).toBeGreaterThanOrEqual(0);
  await expect.poll(async () => {
    const box = (await prompt.boundingBox())!;
    const send = (await page.getByRole("button", { name: "Send now", exact: true }).boundingBox())!;
    return box.y + box.height <= send.y && send.y + send.height <= 372;
  }).toBe(true);
  await expect(prompt).toBeFocused();
  // Editing with the keyboard open must not lock the draft to the shorter height.
  const shortHeight = await prompt.evaluate(el => el.clientHeight);
  await viewport(780);
  await expect.poll(() => prompt.evaluate(el => el.clientHeight)).toBeGreaterThan(shortHeight);
  await expect.poll(bottomGap).toBeLessThanOrEqual(1);
  await expect(prompt).toHaveValue(`${draft}\n5`);
  await onScreen(prompt);
  await onScreen(page.getByRole("button", { name: "Send now", exact: true }));
  await assertViewportLocked(page);
});

test("visual viewport keyboard resize keeps the composer visible without reflowing pinch zoom", async ({ page }) => {
  await page.goto("/#/task/t-idle-rich");
  const composer = page.getByRole("group", { name: "Message composer", exact: true });
  const bottom = () => composer.evaluate(el => el.getBoundingClientRect().bottom);
  const editor = composer.getByRole("textbox", { name: "Message", exact: true });
  await editor.tap();
  await editor.fill("입력 중");
  await editor.evaluate((el: HTMLTextAreaElement) => {
    el.setSelectionRange(1, 2);
    el.addEventListener("blur", () => el.dataset.lostFocus = "true");
  });
  const originalBottom = await bottom();
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport, "height", { configurable: true, value: 480 });
    window.visualViewport!.dispatchEvent(new Event("resize"));
  });
  await expect.poll(bottom).toBeLessThanOrEqual(480);
  expect((await page.getByLabel("Session transcript").boundingBox())!.height).toBeGreaterThan(100);
  const settings = page.getByRole("button", { name: "Configure task settings" });
  const dialog = page.getByRole("dialog");
  const send = (await composer.getByRole("button", { name: "Send now", exact: true }).boundingBox())!;
  await settings.tap();
  await expect.poll(() => dialog.boundingBox().then(r => r!.y + r!.height)).toBeLessThanOrEqual(480);
  // Hit the physical location of Send through the dismissal surface.
  await page.touchscreen.tap(send.x + send.width / 2, send.y + send.height / 2);
  await expect(dialog).toBeHidden();
  await settings.tap();
  await page.keyboard.press("Control+Enter");
  await expect(dialog).toBeHidden();
  await expect(editor).toHaveValue("입력 중");
  await settings.tap();
  await dialog.getByRole("button", { name: /^Permission/ }).tap();
  await dialog.getByRole("button", { name: "Back", exact: true }).tap();
  await expect(editor).toBeFocused();
  await dialog.getByRole("option").first().tap();
  await expect(editor).toBeFocused();
  await expect(editor).not.toHaveAttribute("data-lost-focus");
  expect(await editor.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd])).toEqual([1, 2]);
  await settings.tap();
  await page.keyboard.insertText("력하는");
  await expect(dialog).toBeHidden();
  await expect(editor).toHaveValue("입력하는 중");
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport, "scale", { configurable: true, value: 2 });
    window.visualViewport!.dispatchEvent(new Event("resize"));
  });
  await expect.poll(bottom).toBeCloseTo(originalBottom, 0);
});

test("permission selection exposes the scope and keeps high risk visible after closing the menu", async ({ page }) => {
  await page.goto("/#/new/space/repo-app");
  await page.getByLabel("Prompt", { exact: true }).focus();
  await page.getByRole("button", { name: "Configure task settings" }).click();
  const permission = page.getByRole("combobox", { name: "Permission", exact: true });
  await expect(permission).toHaveText("Accept edits");
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await page.getByRole("button", { name: /^Choose account,/ }).click();
  await page.getByRole("radio", { name: "Codex", exact: true }).click();
  await page.getByLabel("Prompt", { exact: true }).focus();
  await page.getByRole("button", { name: "Configure task settings" }).click();
  await expect(permission).toHaveText("Workspace");
  await permission.click();
  const full = page.getByRole("option", { name: /Full access.*High risk/ });
  await expect(full).toHaveAccessibleDescription("Disable the filesystem sandbox");
  await full.click();
  await expect(permission).toContainText("Full access · High risk");
});

test("rejected image-only first messages remain editable", async ({ page }) => {
  await page.goto("/#/new/space/repo-app");
  const action = page.getByRole("button", { name: "Send now", exact: true });
  const fileChooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Add attachments" }).click();
  await page.getByRole("menuitem", { name: "Photos" }).click();
  await (await fileChooser).setFiles({ name: "screenshot.png", mimeType: "image/png", buffer: png });
  await expect(page.getByAltText("attachment 1")).toBeVisible();
  await expect(action).toBeEnabled();
  const path = "/api/tasks";
  await page.route(`**${path}`, (r) => r.fulfill({ status: 400, json: { error: "Try again" } }));
  const request = page.waitForRequest((r) => r.method() === "POST" && new URL(r.url()).pathname === path);
  await action.click();
  const payload = (await request).postDataJSON();
  expect(payload.images).toHaveLength(1);
  expect(payload.prompt).toBe("");
  await page.getByRole("button", { name: "Edit message", exact: true }).click();
  await expect(action).toBeEnabled();
  await expect(page.getByAltText("attachment 1")).toBeVisible();
  await page.getByRole("button", { name: "Remove image 1" }).click();
  await expect(action).toBeDisabled();
});

test("follow-up settings submit only changed overrides and allow resetting to default", async ({ page }) => {
  await page.goto("/#/task/t-idle-rich");
  await page.route("**/api/tasks/t-idle-rich/messages", (r) => r.fulfill({ json: { revision: 1, paused: false, runId: null, messages: [] } }));
  await page.getByRole("textbox", { name: "Message", exact: true }).fill("Continue");
  await page.getByRole("button", { name: "Configure task settings" }).click();
  await page.getByRole("combobox", { name: "Model", exact: true }).click();
  await page.getByRole("option", { name: "Default", exact: true }).click();
  await page.getByRole("combobox", { name: "Permission", exact: true }).click();
  await page.getByRole("option", { name: "Default", exact: true }).click();
  await page.getByRole("combobox", { name: "Effort", exact: true }).click();
  await page.getByRole("option", { name: "high", exact: true }).click();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  const request = page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/messages"));
  await page.getByRole("button", { name: "Send now", exact: true }).click();
  expect((await request).postDataJSON()).toMatchObject({ mode: "send", text: "Continue", settings: { model: "", permission: "cli-default" } });
  await expect(page.getByRole("textbox", { name: "Message", exact: true })).toBeEmpty();
});

test("Codex follow-up sends supported effort overrides and resets after changing models", async ({ page }) => {
  await page.goto("/#/task/t-idle-tokens");
  await page.route("**/api/tasks/t-idle-tokens/messages", (r) => r.fulfill({ json: { revision: 1, paused: false, runId: null, messages: [] } }));
  await page.getByRole("textbox", { name: "Message", exact: true }).fill("Continue with more reasoning");
  await page.getByRole("button", { name: "Configure task settings" }).click();
  const effort = page.getByRole("combobox", { name: "Effort", exact: true });
  await page.getByRole("combobox", { name: "Model", exact: true }).click();
  await page.getByRole("option", { name: "fixture-model-a", exact: true }).click();
  await effort.click();
  await page.getByRole("option", { name: "ultra", exact: true }).click();
  await page.getByRole("combobox", { name: "Model", exact: true }).click();
  await page.getByRole("option", { name: "fixture-model-g", exact: true }).click();
  await expect(effort).toHaveText("Default");
  await page.getByRole("button", { name: "Done", exact: true }).click();
  const request = page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/messages"));
  await page.getByRole("button", { name: "Send now", exact: true }).click();
  expect((await request).postDataJSON().settings).toEqual({ effort: "" });
});
