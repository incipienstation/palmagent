import { test, expect } from "@playwright/test";
import { assertViewportLocked } from "./_helpers";
import { tasks } from "../fixtures.mjs";
import { installScopedStream, open, send } from "./_scoped-stream";

test("Codex answers carry question identities and preserve input after delivery failure", async ({ page }) => {
  await installScopedStream(page);
  await open(page, "t-input");
  const task = { ...structuredClone(tasks.find(t => t.taskId === "t-input")!), agent: "codex" as const,
    pendingInput: { requestId: "17", questions: [
      { id: "first", question: "Choose", options: [{ label: "Yes" }] },
      { id: "second", question: "Choose", options: [] },
    ] } };
  await send(page, task.taskId, { type: "tasks", tasks: [task], historyThrough: 0 });
  await page.getByRole("radio", { name: "Yes", exact: true }).click();
  await page.getByRole("button", { name: "Next question", exact: true }).click();
  await page.getByRole("textbox", { name: "Written answer or additional context" }).fill("Custom answer");
  let release: () => void = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/tasks/t-input/answer", async route => {
    await gate;
    await route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: "Answer delivery could not be confirmed." }) });
  });
  const request = page.waitForRequest(r => r.url().endsWith("/api/tasks/t-input/answer"));
  await page.getByRole("button", { name: "Send answers", exact: true }).click();
  const body = (await request).postDataJSON();
  expect(body.answers).toEqual([
    { questionId: "first", question: "Choose", selected: ["Yes"] },
    { questionId: "second", question: "Choose", selected: [], notes: "Custom answer" },
  ]);
  await expect(page.getByRole("button", { name: "Send answers", exact: true })).toBeDisabled();
  await expect(page.getByRole("progressbar")).toBeVisible();
  release();
  await expect(page.getByText("Answer delivery could not be confirmed.", { exact: true })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Written answer or additional context" })).toHaveValue("Custom answer");
  await expect(page.getByRole("button", { name: "Send answers", exact: true })).toBeEnabled();
  await send(page, task.taskId, { type: "tasks", tasks: [{ ...task,
    pendingInput: { requestId: "18", questions: [{ id: "next", question: "Next question", options: [] }] },
  }] });
  await expect(page.getByRole("textbox", { name: "Written answer or additional context" })).toHaveCount(1);
  await expect(page.getByRole("textbox", { name: "Written answer or additional context" })).toHaveValue("");
});

test("approval request keeps full details accessible beside explicit decisions", async ({ page }) => {
  await page.goto("/#/task/t-await");
  await expect(page.locator("[data-transcript-root] [data-approval-card]")).toHaveCount(1);
  await expect(page.locator("[data-approval-card] code").filter({ hasText: "DROP TABLE legacy_events" })).toBeVisible();
  const details = page.getByRole("button", { name: "Request details", exact: true });
  await details.focus();
  await page.keyboard.press("Enter");
  await expect(details).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("pre").filter({ hasText: /"reason":\s*"destructive schema change"/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Allow once", exact: true })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Deny", exact: true })).toBeEnabled();
  await assertViewportLocked(page);
});

// The AskUserQuestion flow: a task paused on a question (awaiting_input) renders
// the tap-to-answer QuestionCard, and answering posts to /api/tasks/:id/answer.
test.describe("awaiting input (AskUserQuestion)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/#/task/t-input");
    await expect(page.getByRole("heading", { name: "Scaffold a new settings screen" })).toBeVisible();
    await expect(page.getByRole("progressbar")).toBeVisible();
  });

  test("one question is visible and navigation stays within the viewport", async ({ page }) => {
    await assertViewportLocked(page);
    await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuetext", "Question 1 of 2");
    await expect(page.getByRole("checkbox")).toHaveCount(0);
    await expect(page.getByRole("textbox", { name: "Written answer or additional context" })).toBeVisible();
    await expect(page.locator("[data-question-card] [data-shortcut]")).toHaveCount(0);
    await page.setViewportSize({ width: 360, height: 520 });
    const body = page.getByLabel("Question and answers", { exact: true });
    await body.focus();
    await body.press("End");
    await expect.poll(() => body.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    await expect(page.getByRole("textbox", { name: "Written answer or additional context" })).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("progressbar")).toBeInViewport({ ratio: 1 });
    await assertViewportLocked(page);
    const skip = page.getByRole("button", { name: "Skip", exact: true });
    await expect(skip).toBeInViewport();
    await skip.click();
    await expect(page.getByRole("checkbox", { name: /Notifications/ })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Written answer or additional context" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Send answers" })).toBeInViewport();
  });

  test("the request menu can send a partial answer", async ({ page }) => {
    await page.getByRole("radio", { name: /Tailwind utilities/ }).check();
    await page.getByRole("button", { name: "Question request options" }).click();
    const send = page.getByRole("menuitem", { name: "Send answers so far" });
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.url().includes("/api/tasks/t-input/answer") && r.method() === "POST"),
      send.click(),
    ]);
    const body = req.postDataJSON();
    expect(body.requestId).toBe("req-ask-1");
    expect(body.answers[0].selected).toContain("Tailwind utilities");
  });

  test("step navigation preserves multiple choices and notes without submitting", async ({ page }) => {
    let submissions = 0;
    page.on("request", request => { if (request.url().endsWith("/answer")) submissions++; });
    await page.getByRole("radio", { name: /Tailwind utilities/ }).click();
    await page.getByRole("button", { name: "Next question", exact: true }).click();
    await page.getByRole("checkbox", { name: /Notifications/ }).click();
    await page.getByRole("checkbox", { name: /Appearance/ }).click();
    await page.getByRole("textbox", { name: "Written answer or additional context" }).fill("Keep my theme preference");
    await page.getByRole("button", { name: "Previous question", exact: true }).click();
    await expect(page.getByRole("radio", { name: /Tailwind utilities/ })).toBeChecked();
    await page.getByRole("button", { name: "Next question", exact: true }).click();
    await expect(page.getByRole("checkbox", { name: /Notifications/ })).toBeChecked();
    await expect(page.getByRole("checkbox", { name: /Appearance/ })).toBeChecked();
    await expect(page.getByRole("textbox", { name: "Written answer or additional context" })).toHaveValue("Keep my theme preference");
    expect(submissions).toBe(0);
    const request = page.waitForRequest(r => r.url().endsWith("/answer"));
    await page.getByRole("button", { name: "Send answers" }).click();
    expect((await request).postDataJSON().answers[1]).toMatchObject({
      selected: ["Notifications", "Appearance"], notes: "Keep my theme preference",
    });
  });
});
