import { test, expect, type Page } from "@playwright/test";
import { tasks, repos } from "../fixtures.mjs";
import { assertViewportLocked, captureForReview } from "./_helpers";
import { installInbox, send } from "./_inbox-stream";

async function filterStatus(page: Page, label: string) {
  await page.getByRole("button", { name: /^Filters(?:,|$)/ }).click();
  const sheet = page.getByRole("dialog", { name: "Task filters" });
  await sheet.getByRole("combobox", { name: "Status", exact: true }).click();
  await page.getByRole("option", { name: label, exact: true }).click();
  await sheet.getByRole("button", { name: "Done", exact: true }).click();
}

test.describe("inbox", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Tasks", exact: true })).toBeVisible();
    // Wait for the task snapshot to arrive over SSE (an idle task's title).
    await expect(page.getByText("Wire the web QA harness")).toBeVisible();
  });

  test("status filters work across Spaces and restore on Back", async ({ page }) => {
    const group = page.getByRole("region", { name: "sample-app tasks", exact: true });
    await filterStatus(page, "Needs input");
    const attention = page.getByRole("region", { name: "Needs input", exact: true });
    await expect(attention.getByText("Scaffold a new settings screen", { exact: true })).toBeVisible();
    await expect(page.getByTestId("inbox-content").getByRole("button", { name: /^Actions for / })).toHaveCount(tasks.filter(task => task.status === "awaiting_input").length);
    await attention.getByRole("button", { name: /Scaffold a new settings screen/ }).first().click();
    await page.goBack();
    await expect(page.getByRole("button", { name: "Clear status filter" })).toContainText("Needs input");
    await filterStatus(page, "Needs approval");
    await expect(page.getByTestId("inbox-content").getByRole("button", { name: /^Actions for / })).toHaveCount(tasks.filter(task => task.status === "awaiting_approval").length);
    await page.getByRole("button", { name: "Clear status filter" }).click();
    await page.getByRole("radio", { name: "Space", exact: true }).click();
    await expect(group.getByText("Wire the web QA harness", { exact: true })).toBeVisible();
    await filterStatus(page, "Needs input");
    const task = group.getByRole("button", { name: /^Scaffold a new settings screen/ });
    await expect(task).toHaveAccessibleDescription("Needs input");
    await expect(task).not.toContainText("Needs input");
  });

  test("pull-to-refresh updates data while retaining the list and search", async ({ page }) => {
    await page.getByRole("searchbox", { name: "Search tasks" }).fill("QA");
    const input = await page.getByRole("searchbox", { name: "Search tasks" }).elementHandle();
    let loads = 0; page.on("load", () => loads++);
    const touch = await page.context().newCDPSession(page);
    const box = await page.getByTestId("inbox-content").boundingBox();
    if (!box) throw new Error("Task list is missing");
    const x = box.x + box.width / 2, y = box.y + 12;
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (const dy of [16, 60, 110, 160]) {
      await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + dy }] });
    }
    await expect(page.getByRole("status").filter({ hasText: "Release to refresh" })).toHaveCount(1);
    const refreshed = page.waitForResponse(response => new URL(response.url()).pathname === "/api/tasks");
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await refreshed;
    await expect(page.getByRole("status").filter({ hasText: "Refreshed" })).toHaveCount(1);
    await expect(page.getByRole("searchbox", { name: "Search tasks" })).toHaveValue("QA");
    expect(await input!.evaluate(el => el.isConnected)).toBe(true);
    expect(loads).toBe(0);
  });

});

test("an open task list reveals streamed provider titles and respects reduced motion", async ({ page }) => {
  await installInbox(page);
  await page.goto("/");
  const content = page.getByTestId("inbox-content");
  await expect(content.getByText(tasks[0].title!, { exact: true })).toBeVisible();
  const task = { ...tasks[0], title: undefined, prompt: "First message" };
  await send(page, { type: "tasks", tasks: [task] });
  await expect(content.getByText(task.prompt, { exact: true })).toBeVisible();

  await page.clock.install({ time: new Date("2030-01-01T00:00:00Z") });
  await page.clock.pauseAt(new Date("2030-01-01T00:01:00Z"));
  const providerTitle = "새 대화의 제목 🌱";
  await send(page, { type: "tasks", tasks: [{ ...task, providerTitle }] });
  const row = content.getByRole("button", { name: /^새 대화의 제목 🌱/ });
  await expect(row).toBeVisible();
  await page.clock.runFor(96);
  const remaining = await row.locator(".invisible").textContent();
  expect(remaining?.length).toBeGreaterThan(0);
  expect(remaining!.length).toBeLessThan(providerTitle.length);
  await page.clock.runFor(800);
  await expect(row.getByText(providerTitle, { exact: true })).toBeVisible();
  await expect(row.locator(".invisible")).toHaveCount(0);
  await page.clock.resume();

  await page.emulateMedia({ reducedMotion: "reduce" });
  await send(page, { type: "tasks", tasks: [{ ...task, providerTitle: "두 번째 제목" }] });
  const reduced = content.getByRole("button", { name: /^두 번째 제목/ });
  await expect(reduced.getByText("두 번째 제목", { exact: true })).toBeVisible();
  await expect(reduced.locator(".invisible")).toHaveCount(0);
});

test("a burst of task activity settles on the latest order while row content stays live", async ({ page }) => {
  await installInbox(page);
  await page.goto("/");
  const group = page.getByRole("region", { name: "Working", exact: true });
  await expect(group).toBeVisible();
  const running = tasks.find(task => task.status === "running")!;
  const [first, second, third] = ["First", "Second", "Third"].map((title, i) =>
    ({ ...running, taskId: title, title, lastActivityAt: 3 - i }));
  await send(page, { type: "tasks", tasks: [first, second, third] });
  const rows = group.locator("[data-swipe-surface]");
  await expect(rows.first()).toContainText("First");

  await page.clock.install({ time: new Date("2030-01-01T00:00:00Z") });
  await page.clock.pauseAt(new Date("2030-01-01T00:01:00Z"));
  await send(page, { type: "task-changes", tasks: [{ ...third, lastActivityAt: 4 }], removed: [] });
  await send(page, { type: "task-changes", tasks: [{ ...second, title: "Second updated", lastActivityAt: 5 }], removed: [] });
  await expect(rows.nth(1)).toContainText("Second updated");
  await page.clock.runFor(200);
  await expect(rows).toHaveText([/Second updated/, /Third/, /First/]);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await send(page, { type: "task-changes", tasks: [{ ...first, lastActivityAt: 6 }], removed: [] });
  await expect(rows.first()).toContainText("First");
  expect(await group.locator("[data-swipe-row]").evaluateAll(items => items.flatMap(item => item.getAnimations()).length)).toBe(0);
});

test("response requests move between Needs input and Working once as work resumes", async ({ page }) => {
  await installInbox(page);
  await page.goto("/");
  const content = page.getByTestId("inbox-content");
  const attention = content.getByRole("region", { name: "Needs input", exact: true });
  const group = content.getByRole("region", { name: "Working", exact: true });
  await expect(group).toBeVisible();
  const request = { ...tasks[0], taskId: "new-request", repoId: "repo-notes", title: "Choose a release target" };
  await send(page, { type: "tasks", tasks: [...tasks, request] });
  const row = attention.locator("[data-swipe-surface]").filter({ hasText: request.title });
  await expect(row).toBeVisible();
  await expect(row.getByText("notes", { exact: true })).toBeVisible();
  await expect(content.getByRole("button", { name: `Actions for ${request.title}`, exact: true })).toHaveCount(1);
  await send(page, { type: "tasks", tasks: [...tasks, { ...request, pinnedAt: 1 }] });
  const pinned = content.getByRole("region", { name: "Pinned tasks" });
  await expect(pinned.getByText("Needs input", { exact: true })).toBeVisible();
  await expect(content.getByText(request.title, { exact: true })).toHaveCount(1);
  await send(page, { type: "tasks", tasks: [...tasks, { ...request, status: "running", pendingInput: undefined }] });
  await expect(row).toHaveCount(0);
  await expect(group.getByText(request.title, { exact: true })).toBeVisible();
  await expect(content.getByRole("button", { name: `Actions for ${request.title}`, exact: true })).toHaveCount(1);
  await send(page, { type: "tasks", tasks: tasks.filter(task => !["awaiting_input", "awaiting_approval"].includes(task.status)) });
  await expect(attention).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "No tasks yet" })).toHaveCount(0);
});

test("a stopped turn stays out of Done in Space groups and filters across layouts", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 850 });
  await page.goto("/#/spaces/repo-app");
  const content = page.getByTestId("inbox-content");
  const stopped = content.getByRole("region", { name: "Stopped" });
  const done = content.getByRole("region", { name: "Done" });
  await expect(stopped).toContainText("Interrupted across a deploy");
  await expect(done).toContainText("Wire the web QA harness");
  await filterStatus(page, "Done");
  await expect(stopped).toHaveCount(0);
  await expect(content.getByText("Done", { exact: true })).toHaveCount(1);
  await page.setViewportSize({ width: 390, height: 818 });
  await expect(done).toBeVisible();
  await filterStatus(page, "Stopped");
  await expect(done).toHaveCount(0);
  await expect(stopped).toContainText("Interrupted across a deploy");
});

test("local and disconnected requests keep their real control state outside Needs input", async ({ page }) => {
  await installInbox(page);
  await page.goto("/");
  await expect(page.getByTestId("inbox-content").getByText("Scaffold a new settings screen", { exact: true })).toBeVisible();
  const control = { owner: "local" as const, home: "/sessions", transcript: "/sessions/local.jsonl", cursor: 0, prefixHash: "fixture" };
  await send(page, { type: "tasks", tasks: [
    { ...tasks[0], taskId: "local-request", title: "Local request", sessionControl: control },
    { ...tasks[0], taskId: "disconnected-request", title: "Disconnected request", sessionControl: { ...control, owner: "shared", connection: "reconnecting" } },
  ] });
  await expect(page.getByRole("region", { name: "Needs input", exact: true })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Local shell", exact: true })).toContainText("Local request");
  await expect(page.getByRole("region", { name: "Reconnecting", exact: true })).toContainText("Disconnected request");
  await send(page, { type: "tasks", tasks: [
    { ...tasks[0], taskId: "disconnected-request", title: "Reconnected request", sessionControl: { ...control, owner: "shared", connection: "connected" } },
  ] });
  await expect(page.getByRole("region", { name: "Needs input", exact: true }).getByText("Reconnected request", { exact: true })).toBeVisible();
});

for (const width of [320]) test(`attention rows keep Space context, search and navigation at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 780 });
  await installInbox(page);
  const longName = "A long Space name shared by multiple folders";
  await page.route("**/api/repos", route => route.fulfill({ json: { repos: [
    { ...repos[0], name: longName, path: "/projects/first/work" },
    { ...repos[1], name: longName, path: "/projects/second/work" },
  ] } }));
  await page.goto("/");
  await expect(page.getByTestId("inbox-content").getByText("Scaffold a new settings screen", { exact: true })).toBeVisible();
  await send(page, { type: "tasks", tasks: [tasks[0], { ...tasks[1], repoId: repos[1].id }] });
  const attention = page.getByRole("region", { name: "Needs input", exact: true });
  const title = page.getByRole("heading", { name: "Tasks", exact: true });
  await expect(title).toBeVisible();
  // A clipped title can still fit inside a page with no horizontal overflow.
  for (const size of ["125%", ""]) {
    await page.evaluate(value => { document.documentElement.style.fontSize = value; }, size);
    expect(await title.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight &&
      el.clientHeight <= Math.ceil(parseFloat(getComputedStyle(el).lineHeight)))).toBe(true);
  }
  const content = page.getByTestId("inbox-content");
  const context = content.locator("[title]").filter({ hasText: longName });
  await expect(context).toHaveCount(2);
  await expect(context.filter({ hasText: "second/work" })).toHaveCount(1);
  const names = await context.allTextContents();
  expect(names[0]).not.toBe(names[1]);
  for (const row of await content.locator("[data-swipe-surface]").all()) {
    expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const contextBox = (await row.locator("[title]").boundingBox())!;
    const headline = (await row.locator("span").first().boundingBox())!;
    expect(Math.abs((headline.y + headline.height / 2) - (contextBox.y + contextBox.height / 2))).toBeLessThan(2);
    expect(contextBox.x).toBeGreaterThanOrEqual(headline.x + headline.width);
  }
  await assertViewportLocked(page);
  await captureForReview(page, `tasks-attention-${width}.png`);
  const search = page.getByRole("searchbox", { name: "Search tasks" });
  await search.fill(names[0]);
  await expect(context).toHaveText([names[0]]);
  await search.fill("Scaffold");
  await expect(attention.locator("[data-swipe-surface]")).toHaveCount(1);
  await expect(attention).not.toContainText(tasks[0].pendingInput!.questions[0].question);
  await page.getByRole("radio", { name: "Space", exact: true }).click();
  await expect(search).toHaveValue("Scaffold");
  await expect(attention).toHaveCount(0);
  const match = page.getByTestId("inbox-content").locator("[data-swipe-surface]");
  await expect(match).toHaveCount(1);
  await expect(match).toContainText("Needs input");
  await match.focus();
  await expect(match).toBeFocused();
  await match.press("Enter");
  await expect(page).toHaveURL(/#\/task\/t-input$/);
  await page.goBack();
  await expect(search).toHaveValue("Scaffold");
  await expect(page.getByRole("radio", { name: "Space", exact: true })).toBeChecked();
  await expect(match).toHaveCount(1);
});

test("one filter entry keeps zero-result statuses keyboard reachable", async ({ page }) => {
  await installInbox(page);
  await page.goto("/");
  const trigger = page.locator("header").getByRole("button", { name: /^Filters(?:,|$)/ });
  await expect(trigger).toBeVisible();
  await expect(page.getByRole("combobox")).toHaveCount(0);
  await expect(page.getByRole("radiogroup", { name: "Quick task filters" })).toHaveCount(0);
  await send(page, { type: "tasks", tasks: tasks.filter(task => task.status === "idle") });
  await trigger.focus();
  await trigger.press("Enter");
  const sheet = page.getByRole("dialog", { name: "Task filters" });
  const select = sheet.getByRole("combobox", { name: "Status", exact: true });
  await select.focus();
  await select.press("ArrowDown");
  await expect(page.getByRole("option", { name: "Needs approval", exact: true })).toBeVisible();
  await page.getByRole("option", { name: "Needs input", exact: true }).click();
  await sheet.getByRole("button", { name: "Done", exact: true }).click();
  await expect(page.getByText("No tasks match these filters", { exact: true })).toBeVisible();
  await expect(page.getByText("0 tasks found", { exact: true })).toBeVisible();
  await expect(trigger).toHaveAccessibleName("Filters, 1 active");
  const chip = page.getByRole("button", { name: "Clear status filter" });
  await chip.focus();
  await chip.press("Enter");
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAccessibleName("Filters");
  await expect(chip).toHaveCount(0);
  await expect(page.getByText("Wire the web QA harness", { exact: true })).toBeVisible();
});

test("compact rows retain prompt search and PR actions without opening the task", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 });
  await page.goto("/#/");
  const task = tasks.find(task => task.prs && task.prs.length > 1)!;
  const search = page.getByRole("searchbox", { name: "Search tasks" });
  await search.fill(task.prompt);
  const row = page.locator('[data-swipe-surface]').filter({ hasText: task.title! });
  await expect(row).toHaveCount(1);
  await expect(row.getByText(task.prompt, { exact: true })).toHaveCount(0);
  await expect(row.getByText(new RegExp(`^${task.agent}$`, "i"))).toHaveCount(0);
  await expect(row.locator("time")).toHaveCount(0);
  const listUrl = page.url();
  const actions = page.getByRole("button", { name: `Actions for ${task.title}` });
  await actions.press("Enter");
  await page.getByRole("menuitem", { name: /Pull requests/ }).press("Enter");
  await expect(page.getByRole("dialog", { name: "Pull requests" })).toBeVisible();
  await expect(page.getByRole("dialog").getByRole("link")).toHaveCount(task.prs!.length);
  await expect(page).toHaveURL(listUrl);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Pull requests" })).toHaveCount(0);
  await expect(actions).toBeFocused();
  await expect(search).toHaveValue(task.prompt);
  await expect(page).toHaveURL(listUrl);
  await assertViewportLocked(page);
});
