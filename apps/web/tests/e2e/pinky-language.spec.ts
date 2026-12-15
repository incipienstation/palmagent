import { expect, test } from "@playwright/test";
import { tasks } from "../fixtures.mjs";
import { captureForReview } from "./_helpers";
import { installScopedStream, send, type Harness } from "./_session-stream";

test.use({ serviceWorkers: "block", locale: "en-US" });

test("Pinky keeps the draft and switches all rooms after the language is saved", async ({ page }) => {
  const taskId = "p_home_language";
  const task = { ...tasks[0], taskId, agent: "codex", origin: "pinky", title: "Pinky", prompt: "", status: "idle" };
  let language = "en";
  let failNextSave = true;
  await installScopedStream(page);
  await page.addInitScript(() => localStorage.setItem("pref:pinky", "on"));
  await page.route("**/api/pinky/threads", route => route.fulfill({ json: { tasks: [task] } }));
  await page.route("**/api/pinky/threads/*/history?**", route => route.fulfill({ json: { events: [], cursor: 0, before: null } }));
  await page.route("**/api/pinky/language", async route => {
    if (route.request().method() === "PUT") {
      expect(route.request().postDataJSON()).toEqual({ language: "ko" });
      if (failNextSave) {
        failNextSave = false;
        return route.fulfill({ status: 409, json: { error: "Try again." } });
      }
      language = "ko";
    }
    return route.fulfill({ json: { language } });
  });
  await page.goto("/#/pinky/" + taskId);
  await expect.poll(() => page.evaluate(id => (window as unknown as Harness).hasScopedStream(id), taskId)).toBe(true);
  await send(page, taskId, { type: "tasks", tasks: [task], historyThrough: 0 });
  await send(page, taskId, { type: "event", event: { taskId, agent: "codex", kind: "assistant_text", ts: Date.now(),
    payload: { text: "The design review is ready.", phase: "final" } } }, 1);
  const draft = "이어서 물어볼 내용";
  await page.getByLabel("Message", { exact: true }).fill(draft);
  await page.getByRole("button", { name: "Pinky menu" }).click();
  await page.getByRole("menuitem", { name: /Language/ }).click();
  const dialog = page.getByRole("dialog", { name: "Language" });
  await expect(dialog.getByRole("radio", { name: "English" })).toBeChecked();
  await dialog.getByRole("radio", { name: "한국어" }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(dialog.getByRole("radio", { name: "English" })).toBeChecked();
  await dialog.getByRole("radio", { name: "한국어" }).click();
  const menu = page.getByRole("button", { name: "Pinky 메뉴" });
  await expect(menu).toBeFocused();
  await expect(page.getByLabel("메시지", { exact: true })).toHaveValue(draft);
  await expect(page.getByText("The design review is ready.", { exact: true })).toBeVisible();
  await menu.click();
  await page.getByRole("menuitem", { name: /언어/ }).click();
  await expect(page.getByRole("radio", { name: "한국어" })).toBeChecked();
  await captureForReview(page, "pinky-language-switch.png");
  await page.goto("/#/pinky/new");
  await page.reload();
  await expect(page.getByRole("heading", { name: "새 대화" })).toBeVisible();
  await menu.click();
  await expect(page.getByRole("menuitem", { name: /언어/ })).toBeVisible();
});
