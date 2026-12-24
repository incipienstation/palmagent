import { installInbox, send } from "./_inbox-stream";
import { routines } from "../fixtures.mjs";
import { test, expect } from "@playwright/test";
import { assertViewportLocked } from "./_helpers";

test("desktop opens one history, remembers the selection and keeps the full list reachable", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 850 });
  await page.goto("/#/routines");
  const rows = page.getByRole("button", { name: /^Details and history for / });
  await expect(rows).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "History", exact: true })).toBeVisible();
  await expect(page.getByText("Skipped (server was down)", { exact: true })).toBeVisible();
  await expect(page.getByText(/^Last run /)).toHaveCount(0);
  await page.getByRole("button", { name: "Collapse navigation" }).click();
  await expect(rows).toHaveCount(1);
  await page.getByRole("button", { name: "Open navigation" }).click();
  const second = routines[1].title!;
  await page.getByRole("button", { name: second, exact: true }).click();
  await expect(rows).toContainText(second);
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  await page.getByRole("button", { name: "Routines", exact: true }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText(second);
  await page.getByRole("button", { name: "All routines", exact: true }).click();
  await expect(rows).toHaveCount(routines.length);
});

test.describe("routines", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/#/routines");
    await expect(page.getByRole("heading", { name: "Routines" })).toBeVisible();
  });

  test("cancelling deletion returns to the row without reopening its menu", async ({ page }) => {
    const actions = page.getByRole("button", { name: /^Actions for / }).first();
    await actions.press("Enter");
    await page.getByRole("menuitem", { name: "Delete routine" }).press("Enter");
    const confirmation = page.getByRole("alertdialog", { name: "Delete this routine?" });
    await expect(confirmation.getByRole("button", { name: "Keep" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(actions).toBeFocused();
    await expect(page.getByRole("menu")).toHaveCount(0);
  });

  test("new routine offers schedule presets and submits supported model effort", async ({ page }) => {
    await page.route("**/api/routines", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      await route.fulfill({ json: { routine: { ...routines[0], id: "r-created", ...route.request().postDataJSON() } } });
    });
    await page.getByRole("button", { name: "New routine" }).click();
    await expect(page.getByText("Schedule", { exact: true })).toBeVisible();
    // Default preset is Daily, which reveals a Time picker (not a raw cron box).
    await expect(page.getByText("Time", { exact: true })).toBeVisible();
    const form = page.locator("form");
    const settings = page.getByRole("dialog", { name: "Agent settings" });
    await form.getByRole("button", { name: /Agent settings/ }).click();
    await settings.getByRole("radio", { name: "Claude", exact: true }).click();
    await settings.getByRole("combobox", { name: "Model", exact: true }).click();
    await page.getByRole("option", { name: "Claude Fixture", exact: true }).click();
    await settings.getByRole("combobox", { name: "Effort", exact: true }).click();
    await expect(page.getByRole("option", { name: "high", exact: true })).toHaveCount(0);
    await page.getByRole("option", { name: "medium", exact: true }).click();
    await settings.getByRole("radio", { name: "Codex", exact: true }).click();
    await settings.getByRole("combobox", { name: "Model", exact: true }).click();
    await expect(page.getByRole("option", { name: "fixture-model-f", exact: true })).toBeVisible();
    await expect(page.getByRole("option", { name: "fixture-retired", exact: true })).toHaveCount(0);
    await page.getByRole("option", { name: "fixture-model-f", exact: true }).click();
    await settings.getByRole("combobox", { name: "Effort", exact: true }).click();
    await expect(page.getByRole("option", { name: "ultra", exact: true })).toHaveCount(0);
    await page.getByRole("option", { name: "max", exact: true }).click();
    await settings.getByRole("button", { name: "Done" }).click();
    await assertViewportLocked(page);
    const prompt = form.getByRole("textbox", { name: "Prompt", exact: true });
    await form.getByRole("button", { name: "Create routine" }).click();
    await expect(prompt).toBeFocused();
    await expect(prompt).toHaveAccessibleDescription("Enter a prompt.");
    await prompt.fill("Review the sample project on schedule.");
    await expect(prompt).not.toHaveAttribute("aria-invalid", "true");
    const request = page.waitForRequest((r) => r.method() === "POST" && new URL(r.url()).pathname === "/api/routines");
    await form.getByRole("button", { name: "Create routine", exact: true }).click();
    expect((await request).postDataJSON()).toMatchObject({ agent: "codex", model: "fixture-model-f", effort: "max" });
  });
});

test("stale routine preferences cannot submit a retired model or unsupported effort", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("pref:routine-model", JSON.stringify({ codex: "fixture-retired" }));
    localStorage.setItem("pref:routine-effort", JSON.stringify({ codex: "minimal" }));
  });
  await page.goto("/#/routines");
  await page.route("**/api/routines", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await route.fulfill({ json: { routine: { ...routines[0], id: "r-created", ...route.request().postDataJSON() } } });
  });
  await page.getByRole("button", { name: "New routine" }).click();
  const form = page.locator("form");
  await form.getByRole("button", { name: /Agent settings/ }).click();
  const settings = page.getByRole("dialog", { name: "Agent settings" });
  await settings.getByRole("radio", { name: "Codex", exact: true }).click();
  await expect(settings.getByRole("combobox", { name: "Model", exact: true })).toHaveText("Default");
  await expect(settings.getByRole("combobox", { name: "Effort", exact: true })).toHaveText("Default");
  await settings.getByRole("button", { name: "Done" }).click();
  await form.locator("textarea").fill("Use current defaults");
  const request = page.waitForRequest((r) => r.method() === "POST" && new URL(r.url()).pathname === "/api/routines");
  await form.getByRole("button", { name: "Create routine", exact: true }).click();
  const payload = (await request).postDataJSON();
  expect(payload.model).toBeUndefined();
  expect(payload.effort).toBeUndefined();
});

test("script creation preserves the agent draft and submits code without agent settings", async ({ page }) => {
  await page.goto("/#/routines");
  await page.route("**/api/routines", async route => {
    if (route.request().method() !== "POST") return route.continue();
    await route.fulfill({ json: { routine: { ...routines[0], id: "script-created", ...route.request().postDataJSON() } } });
  });
  await page.getByRole("button", { name: "New routine" }).click();
  const form = page.locator("form");
  await form.getByLabel("Prompt", { exact: true }).fill("Keep this agent draft");
  await form.getByRole("radio", { name: "Script", exact: true }).click();
  await expect(form.getByRole("button", { name: /Agent settings/ })).toHaveCount(0);
  await form.getByLabel("Script command").fill("node scripts/report.mjs");
  await form.getByLabel("Timeout (seconds)", { exact: true }).fill("60");
  await form.getByRole("radio", { name: "Agent task", exact: true }).click();
  await expect(form.getByLabel("Prompt", { exact: true })).toHaveValue("Keep this agent draft");
  await form.getByRole("radio", { name: "Script", exact: true }).click();
  await expect(form.getByLabel("Script command")).toHaveValue("node scripts/report.mjs");
  await assertViewportLocked(page);
  const request = page.waitForRequest(r => r.method() === "POST" && new URL(r.url()).pathname === "/api/routines");
  await form.getByRole("button", { name: "Create routine", exact: true }).click();
  const payload = (await request).postDataJSON();
  expect(payload).toMatchObject({ kind: "script", script: { command: "node scripts/report.mjs", timeoutSeconds: 60 } });
  expect(payload.agent).toBeUndefined(); expect(payload.prompt).toBeUndefined(); expect(payload.permission).toBeUndefined();
  await page.getByRole("button", { name: "New routine", exact: true }).click();
  await page.getByRole("radio", { name: "Agent task", exact: true }).click();
  await expect(page.getByLabel("Prompt", { exact: true })).toHaveValue("Keep this agent draft");
});

for (const width of [360]) {
  test(`script history displays failure details and escaped output at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 780 });
    await page.route("**/api/routines", route => route.fulfill({ json: { routines: [{ ...routines[0], kind: "script", script: { command: "node scripts/report.mjs", timeoutSeconds: 60 } }] } }));
    await page.route("**/api/routines/*/runs", route => route.fulfill({ json: { runs: [{ id: 1, routineId: routines[0].id, firedAt: Date.now(), status: "failed", exitCode: 7, note: "script timed out", output: "<script>doNotExecute()</script>\n" + "Failure details\n".repeat(60) + "Last output line" }] } }));
    await page.goto("/#/routines");
    await page.getByRole("button", { name: /^Details and history for / }).click();
    await expect(page.getByText("Exit code: 7", { exact: true })).toBeVisible();
    await expect(page.getByText("script timed out", { exact: true })).toBeVisible();
    await expect(page.locator("pre")).toContainText("<script>doNotExecute()</script>");
    const output = page.locator('[data-slot="scroll-area-viewport"][aria-label="Run output"]');
    await expect.poll(() => output.evaluate(el => el.scrollHeight - el.clientHeight)).toBeGreaterThan(256);
    expect((await output.boundingBox())!.height).toBeLessThanOrEqual(256);
    await output.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await expect.poll(() => output.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThanOrEqual(1);
    await assertViewportLocked(page);
  });
}

test("open script history refreshes from SSE without idle polling", async ({ page }) => {
  await installInbox(page);
  await page.clock.install();
  let reads = 0;
  await page.route("**/api/routines", route => route.fulfill({ json: { routines: [{ ...routines[0], kind: "script", script: { command: "true", timeoutSeconds: 60 } }] } }));
  await page.route("**/api/routines/*/runs", route => route.fulfill({ json: { runs: [{ id: 1, routineId: routines[0].id, firedAt: Date.now(), status: ++reads === 1 ? "running" : "succeeded" }] } }));
  await page.goto("/#/routines");
  await page.getByRole("button", { name: /^Details and history for / }).click();
  await expect(page.getByText("Script running", { exact: true })).toBeVisible();
  await page.clock.fastForward(30_000);
  expect(reads).toBe(1);
  await send(page, { type: "read-change", routineId: routines[0].id });
  await expect(page.getByText("Script succeeded", { exact: true })).toBeVisible({ timeout: 6000 });
  expect(reads).toBe(2);
});
