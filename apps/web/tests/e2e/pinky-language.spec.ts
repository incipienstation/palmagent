import { expect, test } from "@playwright/test";
import { tasks } from "../fixtures.mjs";
import { installScopedStream, send, type Harness } from "./_session-stream";

test.use({ serviceWorkers: "block", locale: "ko-KR" });

test("Pinky uses the device language for controls alongside a reply in another language", async ({ page }) => {
  const taskId = "p_home_language";
  const task = { ...tasks[0], taskId, agent: "codex", origin: "pinky", title: "Pinky", prompt: "", status: "idle" };
  await installScopedStream(page);
  await page.addInitScript(() => localStorage.setItem("pref:pinky", "on"));
  await page.route("**/api/pinky/threads", route => route.fulfill({ json: { tasks: [task] } }));
  await page.route("**/api/pinky/threads/*/history?**", route => route.fulfill({ json: { events: [], cursor: 0, before: null } }));
  await page.goto("/#/pinky/" + taskId);
  await expect.poll(() => page.evaluate(id => (window as unknown as Harness).hasScopedStream(id), taskId)).toBe(true);
  await send(page, taskId, { type: "tasks", tasks: [task], historyThrough: 0 });
  await send(page, taskId, { type: "event", event: { taskId, agent: "codex", kind: "assistant_text", ts: Date.now(),
    payload: { text: "The design review is ready.", phase: "final" } } }, 1);
  await expect(page.getByText("The design review is ready.", { exact: true })).toBeVisible();
  await expect(page.getByLabel("메시지", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "뒤로", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Pinky 메뉴" }).click();
  await expect(page.getByRole("menuitem", { name: "대화 기록" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /언어|language/i })).toHaveCount(0);
});
