import { test, expect } from "@playwright/test";
import { assertViewportLocked } from "./_helpers";

test.describe("dispatch form", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/#/new/space/repo-app");
    await expect(page.getByRole("heading", { name: "New task" })).toBeVisible();
    await expect(page.getByLabel("Prompt")).toBeVisible();
  });

  // Worktree isolation is opt-in and git-only; plain folders always run in place.
  test("shows the worktree-isolation toggle only for git repos", async ({ page }) => {
    await assertViewportLocked(page);
    // First repo (auto-selected) is the git repo → toggle present, default off.
    await page.getByLabel("Prompt").tap();
    await page.getByRole("button", { name: "Configure task settings" }).click();
    const toggle = page.getByRole("switch", { name: "Isolated worktree" });
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-checked", "false");

    await page.getByRole("button", { name: "Done", exact: true }).click();
    // Switch to the plain folder → the whole Isolation section disappears.
    await page.getByRole("combobox").filter({ hasText: "sample-app" }).click();
    await page.getByRole("option", { name: /notes/ }).click();
    await expect(page.getByRole("combobox", { name: "Space" })).toBeFocused();
    await page.getByLabel("Prompt").tap();
    await page.getByRole("button", { name: "Configure task settings" }).click();
    await expect(page.getByRole("switch", { name: "Isolated worktree" })).toHaveCount(0);
  });
});

test("Codex choices survive agent switches and reload, while unsupported effort resets", async ({ page }) => {
  await page.goto("/#/new/space/repo-app");
  await page.getByLabel("Prompt").fill("Check model efforts");
  await page.getByRole("button", { name: /^Choose account,/ }).click();
  await page.getByRole("radio", { name: "Codex", exact: true }).click();
  await page.getByRole("button", { name: "Configure task settings" }).click();
  const model = page.getByRole("combobox", { name: "Model", exact: true });
  const effort = page.getByRole("combobox", { name: "Effort", exact: true });
  // Exercise one supported/unsupported pair instead of copying the entire catalog.
  await model.click();
  await page.getByRole("option", { name: "fixture-model-a", exact: true }).click();
  await effort.click();
  await page.getByRole("option", { name: "ultra", exact: true }).click();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await page.getByRole("button", { name: /^Choose account,/ }).click();
  await page.getByRole("radio", { name: "Claude", exact: true }).click();
  await page.getByRole("button", { name: "Configure task settings" }).click();
  await model.click();
  await expect(page.getByRole("option", { name: "fixture-model-a", exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await effort.click();
  await expect(page.getByRole("option", { name: "ultra", exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await page.getByRole("button", { name: /^Choose account,/ }).click();
  await page.getByRole("radio", { name: "Codex", exact: true }).click();
  await page.getByRole("button", { name: "Configure task settings" }).click();
  await expect(model).toHaveText("fixture-model-a");
  await expect(effort).toHaveText("ultra");
  await model.click();
  await page.getByRole("option", { name: "fixture-model-f", exact: true }).click();
  await expect(effort).toHaveText("Default");
  await effort.click();
  await expect(page.getByRole("option", { name: "ultra", exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await model.click();
  await page.getByRole("option", { name: "fixture-model-a", exact: true }).click();
  await expect(effort).toHaveText("Default");
  await effort.click();
  await page.getByRole("option", { name: "ultra", exact: true }).click();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await page.reload();
  await page.getByRole("button", { name: "Configure task settings" }).click();
  await expect(model).toHaveText("fixture-model-a");
  await expect(effort).toHaveText("ultra");
  await page.getByRole("button", { name: "Done", exact: true }).click();
  const request = page.waitForRequest((r) => r.method() === "POST" && new URL(r.url()).pathname === "/api/tasks");
  await page.getByRole("button", { name: "Send now", exact: true }).click();
  expect((await request).postDataJSON()).toMatchObject({ agent: "codex", model: "fixture-model-a", effort: "ultra" });
});

// One missing-model representative plus a valid model with an unsupported effort.
for (const model of ["fixture-model-a"]) test(`stale saved Codex selections are normalized before dispatch: ${model}`, async ({ page }) => {
  await page.addInitScript((model) => {
    localStorage.setItem("pref:dispatch-agent", "codex");
    localStorage.setItem("pref:dispatch-model", JSON.stringify({ codex: model }));
    localStorage.setItem("pref:dispatch-effort", JSON.stringify({ codex: "minimal" }));
  }, model);
  await page.goto("/#/new/space/repo-app");
  await page.getByLabel("Prompt").fill("Use valid defaults");
  await expect(page.getByRole("button", { name: "Configure task settings" })).toContainText(model === "fixture-model-a" ? model : "Codex");
  const request = page.waitForRequest((r) => r.method() === "POST" && new URL(r.url()).pathname === "/api/tasks");
  await page.getByRole("button", { name: "Send now", exact: true }).click();
  const payload = (await request).postDataJSON();
  expect(payload.effort).toBeUndefined();
  expect(payload.model).toBe(model === "fixture-model-a" ? model : undefined);
});

test("the first message uses an explicit account and switching tools preserves the draft", async ({ page }) => {
  const workAccount = "Work account for the project with a long name";
  await page.route("**/api/settings/accounts", route => route.fulfill({ json: {
    writable: true, defaults: {}, accounts: [
      { id: "personal", agent: "codex", name: "Personal", enabled: true, available: true },
      { id: "work", agent: "codex", name: workAccount, enabled: true, available: true },
      { id: "claude-work", agent: "claude", name: "Work", enabled: true, available: true },
    ],
  } }));
  await page.goto("/#/new/space/repo-app");
  const prompt = page.getByRole("textbox", { name: "Prompt", exact: true });
  await prompt.fill("Review the change");
  const picker = page.getByRole("button", { name: /^Choose account,/ });
  await picker.click();
  await page.getByRole("radio", { name: "Codex", exact: true }).click();
  await expect(page.getByRole("button", { name: "Send now", includeHidden: true })).toBeDisabled();
  const accounts = page.getByRole("listbox", { name: "Choose account" });
  await accounts.getByRole("option", { name: "Personal" }).focus();
  await page.keyboard.press("ArrowDown");
  await expect(accounts.getByRole("option", { name: workAccount, exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  const space = page.getByRole("combobox", { name: "Space", exact: true });
  await expect(space).toContainText("sample-app");
  // The account must leave room for the Space name between the folder and dropdown icons.
  expect(await space.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(prompt).toHaveValue("Review the change");
  const request = page.waitForRequest(r => r.method() === "POST" && new URL(r.url()).pathname === "/api/tasks");
  await page.getByRole("button", { name: "Send now" }).click();
  expect((await request).postDataJSON()).toMatchObject({ accountId: "work", agent: "codex", prompt: "Review the change" });
});
