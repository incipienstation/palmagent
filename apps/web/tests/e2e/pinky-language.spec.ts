import { expect, test } from "@playwright/test";
import { tasks } from "../fixtures.mjs";
import { installScopedStream, send, type Harness } from "./_session-stream";

test.use({ serviceWorkers: "block", locale: "ko-KR" });

test("Pinky keeps localized actions clear of wrapped drafts after an English reply", async ({ page }) => {
  const taskId = "p_home_language";
  const task = { ...tasks[0], taskId, agent: "codex", origin: "pinky", title: "Pinky", prompt: "", status: "idle" };
  await installScopedStream(page);
  await page.addInitScript(() => localStorage.setItem("pref:pinky", "on"));
  await page.route("**/api/pinky/threads/*/history?**", route => route.fulfill({ json: { events: [], cursor: 0, before: null } }));
  await page.goto("/#/pinky/" + taskId);
  await expect.poll(() => page.evaluate(id => (window as unknown as Harness).hasScopedStream(id), taskId)).toBe(true);
  await send(page, taskId, { type: "tasks", tasks: [task], historyThrough: 0 });
  await send(page, taskId, { type: "event", event: { taskId, agent: "codex", kind: "assistant_text", ts: Date.now(),
    payload: { text: "The design review is ready.", phase: "final" } } }, 1);
  await expect(page.getByText("The design review is ready.", { exact: true })).toBeVisible();
  const editor = page.getByRole("textbox", { name: "메시지", exact: true });
  const microphone = page.getByRole("button", { name: "음성 입력 시작", exact: true });
  const draft = "프로젝트 작업을 queue에 넣으면 어떤 순서로 진행되는지 설명해 줘. ";
  await editor.fill(draft);
  // A zero-width toolbar can paint over text even when the page fits perfectly.
  const mic = (await microphone.boundingBox())!;
  const box = (await editor.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(mic.x);

  await editor.fill(draft.repeat(8));
  const scroll = page.getByRole("scrollbar", { name: "Scroll message" });
  await expect(scroll).toBeVisible();
  const track = (await scroll.boundingBox())!;
  const textEnd = await editor.evaluate(el => el.getBoundingClientRect().right - parseFloat(getComputedStyle(el).paddingRight));
  expect(textEnd).toBeLessThanOrEqual(track.x);
  expect(track.x + track.width).toBeLessThanOrEqual(mic.x);

  await page.setViewportSize({ width: 320, height: 480 });
  // A resize event can land between two measurements. Wait for the toolbar
  // to enter the shorter viewport before comparing it with the draft.
  await expect(microphone).toBeInViewport({ ratio: 1 });
  const narrow = (await editor.boundingBox())!;
  expect(narrow.y + narrow.height).toBeLessThanOrEqual((await microphone.boundingBox())!.y);
  await expect(editor).toHaveValue(draft.repeat(8));
  await expect(editor).toBeFocused();

  await expect(page.getByRole("button", { name: "뒤로", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Pinky 메뉴" }).click();
  await expect(page.getByRole("menuitem", { name: "메시지 검색" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /언어|language/i })).toHaveCount(0);
});
