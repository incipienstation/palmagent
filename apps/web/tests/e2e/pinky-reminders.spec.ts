import { expect, test } from "@playwright/test";
import { tasks } from "../fixtures.mjs";
import { captureForReview } from "./_helpers";
import { installScopedStream, send, type Harness } from "./_session-stream";

test.use({ serviceWorkers: "block" });

test("a message reminder returns to its source and can be cleared from the room", async ({ page }) => {
  const taskId = "p_home_reminders";
  const source = { key: 1, role: "assistant", text: "The design review is ready." };
  const home = { ...tasks[0], taskId, agent: "codex", origin: "pinky", prompt: "", title: "Pinky", status: "idle" };
  const chatReminder = { at: Date.now() + 7_200_000 };
  await installScopedStream(page);
  await page.addInitScript(() => localStorage.setItem("pref:pinky", "on"));
  await page.route("**/api/pinky/threads", route => route.fulfill({ json: { tasks: [home] } }));
  await page.route("**/api/pinky/threads/*/history?**", route => route.fulfill({ json: { events: [], before: null, cursor: 0 } }));
  await page.route("**/api/pinky/threads/*/pinky-reminder", async route => {
    const { at, replyToKey } = route.request().postDataJSON();
    expect(replyToKey).toBe(source.key);
    const task = { ...home, pinkyReminders: at ? [{ at, replyTo: source }, chatReminder] : [chatReminder] };
    await route.fulfill({ json: { task } });
    await send(page, taskId, { type: "tasks", tasks: [task] });
  });
  await page.goto("/#/pinky/" + taskId);
  await expect.poll(() => page.evaluate(id => (window as unknown as Harness).hasScopedStream(id), taskId)).toBe(true);
  await send(page, taskId, { type: "tasks", tasks: [{ ...home, pinkyReminders: [chatReminder] }], historyThrough: 0 });
  await send(page, taskId, { type: "event", event: { taskId, agent: "codex", kind: "assistant_text", ts: Date.now(),
    payload: { text: source.text, phase: "final" } } }, 1);
  await page.getByLabel("Message", { exact: true }).fill("Keep my room draft");
  await page.getByRole("button", { name: "Message actions: " + source.text }).press("Enter");
  await page.getByRole("button", { name: "Reply", exact: true }).click();
  const panel = page.getByRole("region", { name: "Replying to message" });
  await panel.getByRole("button", { name: "Remind me" }).click();
  const editor = page.getByRole("dialog", { name: "Message reminder" });
  await expect(editor).toContainText(source.text);
  await editor.getByRole("button", { name: "In one hour" }).click();
  await expect(editor).toHaveCount(0);
  await expect(panel).toBeVisible();
  await panel.getByRole("button", { name: "Cancel reply" }).click();
  await expect(page.getByLabel("Message", { exact: true })).toHaveValue("Keep my room draft");
  await page.getByRole("button", { name: "Pinky menu" }).click();
  await page.getByRole("menuitem", { name: "Reminders", exact: true }).click();
  const list = page.getByRole("dialog", { name: "Reminders", exact: true });
  await expect(list.getByRole("button", { name: /This chat/ })).toBeVisible();
  if (process.env.VISUAL_REVIEW_DIR) {
    await expect(page.getByText("Reminder set", { exact: true })).toBeHidden();
    await captureForReview(page, "pinky-upcoming-reminders.png");
  }
  await list.getByRole("button", { name: /design review is ready/ }).click();
  await editor.getByRole("button", { name: "Clear reminder" }).click();
  await expect(editor).toHaveCount(0);
  await page.getByRole("button", { name: "Pinky menu" }).click();
  await page.getByRole("menuitem", { name: "Reminders", exact: true }).click();
  await expect(list.getByRole("button", { name: /design review is ready/ })).toHaveCount(0);
  await expect(list.getByRole("button", { name: /This chat/ })).toBeVisible();
});
