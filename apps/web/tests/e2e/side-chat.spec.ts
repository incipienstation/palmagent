import { test, expect, type Page } from "@playwright/test";
import type { SideChatSnapshot, TaskState, TaskHistoryEvent } from "@palmagent/shared";
import { tasks } from "../fixtures.mjs";
import { installScopedStream, open, send } from "./_scoped-stream";
import { assertViewportLocked } from "./_helpers";

test.use({ serviceWorkers: "block" });
test.setTimeout(60_000);
async function setup(page: Page, firstReply?: string) {
  await installScopedStream(page);
  const task: TaskState = { ...tasks.find(t => t.taskId === "t-idle-rich")!, agent: "codex", model: undefined,
    messageQueue: { revision: 1, paused: false, runId: null, messages: [] } };
  let side: SideChatSnapshot | null = null;
  const calls: { path: string; method: string; body: any }[] = [];
  let counter = 0, unavailable = false;
  await page.route(`**/api/tasks/${task.taskId}`, route => route.fulfill({ json: { task } }));
  const events: TaskHistoryEvent[] = Array.from({ length: 20 }, (_, index) => ({ seq: index + 1, event: {
    taskId: task.taskId, agent: "codex", kind: "assistant_text", ts: index + 1,
    payload: { messageId: `reply-${index}`, text: `Earlier response ${index + 1}.\n\n${"Keep the reading position while asking a side question. ".repeat(12)}` },
  } }));
  await page.route(new RegExp(`/api/tasks/${task.taskId}/history(?:\\?.*)?$`), route => route.fulfill({ json: { events, before: null, cursor: events.length } }));
  await page.route(`**/api/tasks/${task.taskId}/side-chat**`, async route => {
    const request = route.request(), path = new URL(request.url()).pathname, method = request.method();
    const body = method === "GET" ? undefined : request.postDataJSON();
    calls.push({ path, method, body });
    if (unavailable && method === "POST" && path.endsWith("/side-chat")) {
      await route.fulfill({ status: 503, json: { error: "Codex side chat is unavailable." } }); return;
    }
    if (method === "POST" && path.endsWith("/side-chat")) {
      if (!side || side.status === "ended") side = { id: `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`, status: "idle",
        messages: firstReply ? [{ id: "initial", role: "assistant", text: firstReply }] : [], revision: 1, completed: 0 };
    } else if (method === "POST" && path.endsWith("/messages") && side) {
      side = { ...side, status: "running", revision: side.revision + 1, messages: [...side.messages, { id: body.messageId, role: "user", text: body.text }] };
    } else if (method === "POST" && path.endsWith("/stop") && side) side = { ...side, status: "idle", revision: side.revision + 1 };
    else if (method === "DELETE" && side) side = { ...side, status: "ended", revision: side.revision + 1 };
    await route.fulfill({ json: { sideChat: side } });
  });
  let ordinaryMessages = 0;
  await page.route(`**/api/tasks/${task.taskId}/messages`, route => {
    ordinaryMessages++; return route.fulfill({ status: 500, json: { error: "Unexpected main message" } });
  });
  await open(page, task.taskId, { serverHistory: true });
  await send(page, task.taskId, { type: "tasks", tasks: [task], historyThrough: events.length });
  return {
    task, calls, ordinaryMessages: () => ordinaryMessages,
    unavailable: () => { unavailable = true; },
    lost: () => { side = null; },
    complete: () => {
      side = { ...side!, status: "idle", revision: side!.revision + 1, completed: side!.completed + 1,
        messages: [...side!.messages, { id: "answer-" + side!.revision, role: "assistant", text: "The design keeps the main conversation independent." }] };
    },
  };
}
async function show(page: Page, resume = false) {
  await page.getByRole("button", { name: "Task actions", exact: true }).click();
  await page.getByRole("menuitem", { name: resume ? /Resume side chat/ : /^Side chat$/ }).click();
  await expect(page.getByRole("complementary", { name: "Side chat" })).toBeVisible();
}

test("mobile side chat preserves drafts and reading position and routes actions independently", async ({ page }) => {
  const f = await setup(page);
  const main = page.getByRole("textbox", { name: "Message", exact: true });
  await main.fill("Keep my main draft");
  const transcript = page.getByLabel("Session transcript", { exact: true });
  await transcript.hover(); await page.mouse.wheel(0, -600);
  await expect.poll(() => transcript.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeGreaterThan(100);
  const readingPosition = await transcript.evaluate(el => el.scrollTop);
  await show(page);
  const panel = page.getByRole("complementary", { name: "Side chat" });
  const question = panel.getByRole("textbox", { name: "Side question" });
  await expect(question).toBeFocused();
  await expect(main).toBeHidden();
  const send = panel.getByRole("button", { name: "Send side question" });
  const positions = async () => {
    const input = (await question.boundingBox())!;
    const button = (await send.boundingBox())!;
    return { textRight: input.x + input.width, textBottom: input.y + input.height, button };
  };
  await question.fill("Why this design? ".repeat(8));
  await expect.poll(async () => {
    const { textRight, textBottom, button } = await positions();
    return textBottom <= button.y && textRight >= button.x + button.width - 1;
  }).toBe(true);
  await question.fill("Why this design?");
  await expect.poll(async () => {
    const { textRight, textBottom, button } = await positions();
    return textRight <= button.x && textBottom > button.y;
  }).toBe(true);
  // Confirming an IME candidate must never submit the side question.
  await question.dispatchEvent("compositionstart");
  await question.dispatchEvent("keydown", { key: "Escape", isComposing: true, keyCode: 229 });
  await expect(question).toBeFocused();
  await question.press("Control+Enter");
  await question.dispatchEvent("compositionend");
  await question.dispatchEvent("keydown", { key: "Enter", ctrlKey: true, keyCode: 229 });
  expect(f.calls.filter(call => call.path.endsWith("/messages"))).toHaveLength(0);
  await expect(question).toHaveValue("Why this design?");
  await send.click();
  await expect(panel.getByRole("button", { name: "Stop side response" })).toBeVisible();
  await expect(panel.getByRole("group", { name: "Your message" })).toContainText("Why this design?");
  const multilineDraft = Array.from({ length: 20 }, (_, index) => `Draft line ${index + 1}`).join("\n");
  await question.fill(multilineDraft);
  await expect(panel.getByRole("scrollbar", { name: "Scroll message" })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Stop side response" })).toBeInViewport({ ratio: 1 });
  await question.fill("Keep my side draft");
  await panel.getByRole("button", { name: "Back to main chat" }).click();
  await expect(main).toHaveValue("Keep my main draft");
  expect(Math.abs(await transcript.evaluate(el => el.scrollTop) - readingPosition)).toBeLessThan(8);
  await expect(page.getByRole("button", { name: "Task actions", exact: true })).toBeFocused();
  f.complete();
  await expect(page.getByText("Side chat has a new reply", { exact: true })).toHaveCount(1, { timeout: 10_000 });
  await show(page, true);
  await expect(question).toHaveValue("Keep my side draft");
  await expect(panel).toContainText("The design keeps the main conversation independent.");
  if (process.env.SIDE_CHAT_REVIEW_DIR) await page.screenshot({ path: `${process.env.SIDE_CHAT_REVIEW_DIR}/side-chat-360.png` });
  await panel.getByRole("button", { name: "Add to draft" }).click();
  await expect(main).toHaveValue("Keep my main draft\n\nThe design keeps the main conversation independent.");
  await expect(main).toBeFocused();
  expect(f.ordinaryMessages()).toBe(0);
  await show(page, true);
  await panel.getByRole("button", { name: "Send side question" }).click();
  await panel.getByRole("button", { name: "Stop side response" }).click();
  await expect(panel.getByRole("button", { name: "Send side question" })).toBeVisible();
  expect(f.calls.filter(call => call.path.endsWith("/stop"))).toHaveLength(1);
  await panel.getByRole("button", { name: "Side chat actions" }).click();
  await page.getByRole("menuitem", { name: "End side chat" }).click();
  await expect(panel.getByText("Side chat ended", { exact: true })).toBeVisible();
  await expect(panel.getByText("Why this design?", { exact: true })).toBeVisible();
  await panel.getByRole("button", { name: "New side chat" }).click();
  await expect(panel.getByText("Why this design?", { exact: true })).toHaveCount(0);
  await assertViewportLocked(page);
});

test("desktop side chat preserves both drafts as navigation changes the space for two editors", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 780 });
  await setup(page, "A longer side reply.\n\n".repeat(60));
  const main = page.getByRole("textbox", { name: "Message", exact: true });
  const question = page.getByRole("textbox", { name: "Side question" });
  await main.fill("Keep my main draft");
  await show(page);
  await expect(main).toBeVisible();
  await expect(question).toBeFocused();
  const panel = page.getByRole("complementary", { name: "Side chat" });
  const viewport = panel.getByLabel("Side conversation", { exact: true });
  const gap = () => viewport.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop);
  const latest = panel.getByRole("button", { name: "Scroll to bottom" });
  await expect.poll(gap).toBeLessThan(2);
  await viewport.evaluate(el => { el.scrollTop = 0; });
  await expect(latest).toBeVisible();
  await question.fill("Keep my side draft");
  await page.setViewportSize({ width: 1024, height: 780 });
  await expect(main).toBeHidden();
  await expect(question).toBeVisible();
  await page.getByRole("button", { name: "Collapse navigation" }).click();
  await expect(main).toBeVisible();
  await expect(main).toHaveValue("Keep my main draft");
  await expect(question).toHaveValue("Keep my side draft");
  await page.getByRole("button", { name: "Open navigation" }).click();
  await expect(main).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 780 });
  await expect(main).toBeVisible();
  await expect(main).toHaveValue("Keep my main draft");
  await expect(question).toHaveValue("Keep my side draft");
  await expect.poll(gap).toBeGreaterThan(300);
  await latest.click();
  await expect.poll(gap).toBeLessThan(2);
  await expect(latest).toBeHidden();
  await expect(question).toHaveValue("Keep my side draft");
  if (process.env.SIDE_CHAT_REVIEW_DIR) await page.screenshot({ path: `${process.env.SIDE_CHAT_REVIEW_DIR}/side-chat-1280.png` });
  await assertViewportLocked(page);
});

test("jumping to an older reply survives a desktop session switch with both drafts", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 800 });
  const { task } = await setup(page);
  const main = page.getByRole("textbox", { name: "Message", exact: true });
  await main.fill("Main draft");
  await show(page);
  const side = page.getByRole("textbox", { name: "Side question" });
  await side.fill("Side draft");
  await page.getByRole("button", { name: "Back to main chat" }).click();
  await page.getByRole("button", { name: "Jump to message" }).click();
  const search = page.getByRole("searchbox", { name: "Find in conversation" });
  await search.fill("missing passage");
  await expect(page.getByText("No matches in loaded messages.")).toBeVisible();
  await search.fill("Earlier response 4.");
  await page.getByRole("option", { name: /Earlier response 4\./ }).click();
  const answer = page.getByText(/^Earlier response 4\./);
  await expect(answer).toBeInViewport();
  const sessions = page.getByRole("complementary", { name: "Space navigation" });
  await sessions.getByRole("button", { name: "Refactor the SSE hub fan-out", exact: true }).click();
  await expect(main).toHaveValue("");
  await sessions.getByRole("button", { name: task.title!, exact: true }).click();
  await expect(main).toHaveValue("Main draft");
  await expect(answer).toBeInViewport();
  await show(page, true);
  await expect(side).toHaveValue("Side draft");
});

test("btw sends only a side question and provider loss keeps the visible conversation", async ({ page }) => {
  const f = await setup(page);
  const main = page.getByRole("textbox", { name: "Message", exact: true });
  await main.fill("/btw Explain the tradeoff");
  await main.press("Control+Enter");
  const panel = page.getByRole("complementary", { name: "Side chat" });
  await expect(panel.getByText("Explain the tradeoff", { exact: true })).toBeVisible();
  expect(f.ordinaryMessages()).toBe(0);
  f.complete();
  await expect(panel).toContainText("The design keeps the main conversation independent.", { timeout: 10_000 });
  f.lost();
  await expect(panel.getByText("Side chat ended", { exact: true })).toBeVisible({ timeout: 10_000 });
  await expect(panel).toContainText("The design keeps the main conversation independent.");
  await panel.getByRole("button", { name: "Back to main chat" }).click();
  await expect(main).toHaveValue("");
  await expect(main).toBeFocused();
  await show(page);
  await expect(panel.getByText("Side chat ended", { exact: true })).toBeVisible();
  await expect(panel).toContainText("The design keeps the main conversation independent.");
});

test("failed opening keeps the side question editable and main draft intact", async ({ page }) => {
  const f = await setup(page); f.unavailable();
  const main = page.getByRole("textbox", { name: "Message", exact: true });
  await main.fill("Main draft");
  await show(page);
  const panel = page.getByRole("complementary", { name: "Side chat" });
  await expect(panel.getByRole("alert")).toContainText("Codex side chat is unavailable.");
  await panel.getByRole("textbox", { name: "Side question" }).fill("Preserve my question");
  await panel.getByRole("button", { name: "Back to main chat" }).click();
  await expect(main).toHaveValue("Main draft");
  await show(page);
  await expect(panel.getByRole("textbox", { name: "Side question" })).toHaveValue("Preserve my question");
});
