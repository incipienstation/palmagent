import { test, expect, type Page } from "@playwright/test";
import type { TaskState } from "@palmagent/shared";
import { tasks } from "../fixtures.mjs";
import { installScopedStream, open, send, type Harness } from "./_scoped-stream";
import { assertViewportLocked } from "./_helpers";

test.use({ serviceWorkers: "block" });
async function setup(page: Page, patch: Partial<TaskState> = {}) {
  await installScopedStream(page);
  const task: TaskState = { ...tasks.find(t => t.taskId === "t-idle-rich")!, agent: "codex", model: undefined,
    contextUsage: { usedTokens: 84000, windowTokens: 200000, updatedAt: Date.now() },
    messageQueue: { revision: 1, paused: false, runId: null, messages: [] }, ...patch };
  const requests: unknown[] = [];
  await page.route(`**/api/tasks/${task.taskId}`, route => route.fulfill({ json: { task } }));
  await page.route(`**/api/tasks/${task.taskId}/account-limits`, route => route.fulfill({ json: {
    agent: task.agent, state: "ready", checkedAt: Date.now(), ...(task.agent === "claude" ? { modelLimits: [],
      sevenDay: { usedPercent: 8, resetsAt: Date.now() + 86400000 } } : { buckets: [{ id: "codex", name: "Codex",
      primary: { usedPercent: 22, windowMinutes: 300, resetsAt: Date.now() + 3600000 },
      secondary: { usedPercent: 8, windowMinutes: 10080, resetsAt: Date.now() + 86400000 } }] }),
  } }));
  await page.route(`**/api/tasks/${task.taskId}/compact`, route => {
    const request = route.request().postDataJSON(); requests.push(request);
    task.status = "running";
    task.contextUsage = { ...task.contextUsage!, stale: true };
    task.messageQueue = { ...task.messageQueue!, revision: 2, runId: "compact-run", compaction: { requestId: request.requestId, status: "running" } };
    return route.fulfill({ status: 202, json: { task } });
  });
  const snapshot = async () => {
    await expect.poll(() => page.evaluate(id => (window as unknown as Harness).hasScopedStream(id), task.taskId)).toBe(true);
    await send(page, task.taskId, { type: "tasks", tasks: [task], historyThrough: 0 });
  };
  await open(page, task.taskId); await snapshot();
  return { task, snapshot, requests, line: page.getByRole("region", { name: "Session usage" }) };
}

test("Claude live context updates, reconnect snapshots and reload do not need usage events in the visible history", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 820 });
  const f = await setup(page, { agent: "claude" });
  await expect(f.line.getByText("58% left", { exact: true })).toBeVisible();
  f.task.contextUsage = { usedTokens: 160000, windowTokens: 200000, updatedAt: Date.now() };
  await f.snapshot();
  await expect(f.line.getByText("20% left", { exact: true })).toBeVisible();
  await page.reload(); await f.snapshot();
  await expect(f.line.getByText("20% left", { exact: true })).toBeVisible();
  f.task.contextUsage = { ...f.task.contextUsage, stale: true }; await f.snapshot();
  const trigger = f.line.getByRole("button", { name: "Usage details" });
  await expect(trigger).toHaveAccessibleDescription(/Waiting for an updated context reading/);
  await expect(trigger.getByText("20% left", { exact: true })).toHaveCount(0);
  await trigger.click();
  await expect(page.getByRole("dialog").getByText("Waiting for an updated context reading.")).toBeVisible();
  await expect(page.getByRole("dialog").getByText("Last reading: 160,000 / 200,000 tokens used")).toBeVisible();
  f.task.contextUsage = { usedTokens: 10000, windowTokens: 200000, updatedAt: Date.now() }; await f.snapshot();
  await expect(page.getByRole("dialog").getByText("95% context remaining")).toBeVisible();
});

test("Compact from usage details reuses confirmation, restores focus, and waits for a new reading", async ({ page }) => {
  const f = await setup(page);
  const draft = page.getByRole("textbox", { name: "Message", exact: true });
  await draft.fill("Preserve my draft");
  const composer = page.getByRole("group", { name: "Message composer", exact: true });
  const trigger = composer.getByRole("button", { name: "Usage details" });
  // Opening the sheet from the toolbar dismisses the keyboard. The same
  // usage control must still own focus when the confirmation closes.
  await page.setViewportSize({ width: 360, height: 430 });
  await expect(trigger).toHaveAccessibleDescription("Context 58% left");
  await expect(trigger.getByText("58% left", { exact: true })).toBeHidden();
  await trigger.tap();
  const sheet = page.getByRole("dialog", { name: "Session usage" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText("78% left")).toBeVisible();
  await expect(sheet.getByText("92% left")).toBeVisible();
  await page.setViewportSize({ width: 360, height: 780 });
  await page.getByRole("dialog").getByRole("button", { name: "Compact context", exact: true }).click();
  const intro = page.getByRole("alertdialog", { name: "Compact context?" });
  await expect(intro).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await intro.getByRole("button", { name: "Not now" }).click();
  await expect(trigger).toBeFocused();
  expect(f.requests).toHaveLength(0);
  await trigger.click();
  await page.getByRole("dialog").getByRole("button", { name: "Compact context", exact: true }).click();
  await intro.getByRole("button", { name: "Compact context", exact: true }).click();
  await expect.poll(() => f.requests.length).toBe(1); await f.snapshot();
  await expect(f.line.getByRole("status")).toHaveText("Compacting context");
  await expect(page.getByRole("button", { name: "Stop compaction" })).toBeEnabled();
  await trigger.click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Compact context", exact: true })).toBeDisabled();
  await page.keyboard.press("Escape");
  f.task.status = "idle";
  f.task.messageQueue = { ...f.task.messageQueue!, revision: 3, runId: null, compaction: { ...f.task.messageQueue!.compaction!, status: "completed" } };
  await f.snapshot();
  await expect(trigger).toHaveAccessibleDescription(/Waiting for an updated context reading/);
  f.task.contextUsage = { usedTokens: 20000, windowTokens: 200000, updatedAt: Date.now() }; await f.snapshot();
  await expect(trigger).toHaveAccessibleDescription("Context 90% left");
  await expect(draft).toHaveValue("Preserve my draft");
  await assertViewportLocked(page);
});
