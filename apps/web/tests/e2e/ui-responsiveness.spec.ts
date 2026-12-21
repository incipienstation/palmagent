import { test, expect, type Page } from "@playwright/test";
import { tasks } from "../fixtures.mjs";
import { installInbox, send as sendInbox, type InboxHarness } from "./_inbox-stream";
import { installScopedStream, open, send, event, viewport } from "./_session-stream";

test.use({ serviceWorkers: "block" });

const inboxViewport = (page: Page) => page.locator('[data-radix-scroll-area-viewport]:has([data-testid="inbox-content"])');

test("Back restores the inbox search and scroll position", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("searchbox", { name: "Search tasks" }).fill("the");
  await expect(page.getByText("Wire the web QA harness", { exact: true })).toBeVisible();
  await inboxViewport(page).evaluate(el => { el.scrollTop = 500; });
  // Use an actual visible row and record the scroll after Playwright brings it into view.
  const target = page.getByRole("button", { name: /Wire the web QA harness/ }).first();
  await target.scrollIntoViewIfNeeded();
  const top = await inboxViewport(page).evaluate(el => el.scrollTop);
  await target.click();
  await expect(page).toHaveURL(/task\/t-idle-rich/);
  await page.evaluate(() => history.back());
  await expect(page.getByRole("heading", { name: "Tasks", exact: true })).toBeVisible();
  await expect(page.getByRole("searchbox", { name: "Search tasks" })).toHaveValue("the");
  await expect.poll(() => inboxViewport(page).evaluate(el => el.scrollTop)).toBeCloseTo(top, 0);
});

test("large Markdown preserves cross-block references, tables, literal HTML and streamed final text", async ({ page }) => {
  await installScopedStream(page);
  await open(page, "t-run");
  await send(page, "t-run", { type: "tasks", tasks, historyThrough: 0 });
  const text = "Paragraph with **emphasis**.\n\n".repeat(180) +
    "[Late reference][target]\n\n<script>window.markdownExecuted=true</script>\n\n" +
    "[Unsafe](javascript:alert(1))\n\n| Check | Method | Result |\n|---|---|---|\n| Layout overflow | caught by `assertViewportLocked` | easy to miss |\n\n```ts\nconst sample = 1;\n";
  await event(page, "t-run", 1, text);
  await expect(page.getByText("Rendering message…", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("cell", { name: "easy to miss", exact: true })).toBeVisible();
  const identifier = viewport(page).locator("td code");
  await expect(identifier).toHaveText("assertViewportLocked");
  // A narrow column used to split the last two letters onto another line.
  expect(await identifier.evaluate(node => {
    const text = document.createRange();
    text.selectNodeContents(node);
    return text.getClientRects().length;
  })).toBe(1);
  const expand = page.getByRole("button", { name: "Expand table" });
  await expand.click();
  const viewer = page.getByRole("dialog", { name: "Table" });
  await expect(viewer.getByRole("cell", { name: "easy to miss" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(expand).toBeFocused();
  await event(page, "t-run", 2, "```\n\n[target]: https://example.invalid/docs\n\nFinal streamed answer");
  await expect(page.getByRole("link", { name: "Late reference" })).toHaveAttribute("href", "https://example.invalid/docs");
  await expect(page.getByRole("link", { name: "Unsafe", exact: true })).toHaveAttribute("href", "");
  await expect(viewport(page)).toContainText("<script>window.markdownExecuted=true</script>");
  await expect(viewport(page).locator("script")).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { markdownExecuted?: boolean }).markdownExecuted)).toBeUndefined();
  await expect(page.getByText("Final streamed answer", { exact: true })).toBeVisible();
  await expect(page.locator("pre code")).toHaveText("const sample = 1;\n");
  // Keep the composer usable while newer versions of this same message arrive.
  await page.getByRole("textbox", { name: "Message", exact: true }).fill("A draft while streaming");
  for (let seq = 3; seq <= 10; seq++) await event(page, "t-run", seq, `\n\nUpdate ${seq}`);
  await expect(page.getByText("Update 10", { exact: true })).toBeVisible();
  // Completing the turn switches to whole-document rendering; references and
  // formatting must survive that transition without disturbing the draft.
  await send(page, "t-run", { type: "tasks", tasks: tasks.map(task =>
    task.taskId === "t-run" ? { ...task, status: "idle" } : task) });
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Late reference" })).toHaveAttribute("href", "https://example.invalid/docs");
  await expect(page.getByRole("link", { name: "Unsafe", exact: true })).toHaveAttribute("href", "");
  await expect(viewport(page)).toContainText("<script>window.markdownExecuted=true</script>");
  await expect(viewport(page).locator("script")).toHaveCount(0);
  await expect(page.getByRole("cell", { name: "easy to miss", exact: true })).toBeVisible();
  await expect(page.locator("pre code")).toHaveText("const sample = 1;\n");
  await expect(page.getByText("Update 10", { exact: true })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Message", exact: true })).toHaveValue("A draft while streaming");
});

test("long streaming replies stay formatted without Worker support", async ({ page }) => {
  await page.addInitScript(() => { window.Worker = class { constructor() { throw new Error("Worker unavailable"); } } as unknown as typeof Worker; });
  await installScopedStream(page);
  await open(page, "t-run");
  await send(page, "t-run", { type: "tasks", tasks, historyThrough: 0 });
  await event(page, "t-run", 1, "Readable **formatted** text.\n\n".repeat(300));
  await expect(page.getByText("Rendering message…", { exact: true })).toHaveCount(0);
  await expect(page.locator("strong").filter({ hasText: "formatted" })).toHaveCount(300);
  await event(page, "t-run", 2, " Last delta");
  await expect(page.getByText(/Last delta/)).toBeVisible();
});

test("Space headers hand off as the list scrolls and each Space retains its reading position", async ({ page }) => {
  const sample = tasks.find(task => task.taskId === "t-idle-rich")!;
  const list = Array.from({ length: 60 }, (_, index) => ({ ...sample, taskId: `reading-${index}`,
    title: `Reading position ${index}`, repoId: index % 2 ? "repo-app" : "repo-notes", prs: [], branch: undefined, worktreePath: undefined }));
  await installInbox(page, { manualSnapshot: true });
  await page.goto("/");
  await page.getByRole("radio", { name: "Space", exact: true }).click();
  await sendInbox(page, { type: "tasks", tasks: list });
  const pane = inboxViewport(page);
  const groups = page.getByTestId("inbox-content").getByRole("region");
  await expect(groups).toHaveCount(2);
  // The scrollbar must remain reachable alongside the toolbar.
  await pane.hover();
  const thumb = pane.locator("..").locator('[data-slot="scroll-area-thumb"]');
  await thumb.click({ position: { x: 3, y: 4 }, trial: true });
  const header = (await page.locator("header").boundingBox())!;
  const listTop = header.y + header.height;
  const firstHeader = groups.first().getByRole("heading");
  const secondHeader = groups.last().getByRole("heading");
  await pane.evaluate(el => { el.scrollTop = 600; });
  // Taps in the gap below the floating controls must never reach a scrolled row.
  const rowBehindToolbar = await pane.evaluate((el, y) => {
    const { left, width } = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(left + width / 2, y));
  }, listTop - 4);
  expect(rowBehindToolbar).toBe(false);
  const pinnedTop = (await firstHeader.boundingBox())!.y;
  expect(pinnedTop).toBeGreaterThanOrEqual(listTop);
  expect(pinnedTop).toBeLessThan(listTop + 44);
  const secondTop = (await groups.last().boundingBox())!.y;
  await pane.evaluate((el, delta) => { el.scrollTop += delta; }, secondTop - listTop + 100);
  await expect(firstHeader).not.toBeInViewport();
  await expect.poll(async () => (await secondHeader.boundingBox())!.y).toBeCloseTo(pinnedTop, 0);
  await groups.last().getByRole("button", { name: /^New task in/ }).click({ trial: true });
  const lastActions = groups.last().getByRole("button", { name: /^Actions for / }).last();
  await lastActions.focus();
  await expect(lastActions).toBeInViewport({ ratio: 1 });
  // A reconnect notice increases the header inset while the last menu has focus.
  await page.evaluate(() => (window as unknown as InboxHarness).inbox.onerror?.(new Event("error")));
  await expect(page.getByText("Reconnecting…", { exact: true })).toBeVisible();
  const grouping = (await page.getByRole("radio", { name: "Space", exact: true }).boundingBox())!;
  const search = (await page.getByRole("searchbox", { name: "Search tasks" }).boundingBox())!;
  // Grouping stays above the list, with room to scroll the final task clear of search.
  expect(grouping.y + grouping.height).toBeLessThanOrEqual(pinnedTop);
  await expect.poll(async () => {
    const last = (await lastActions.boundingBox())!;
    return last.y + last.height;
  }).toBeLessThanOrEqual(search.y);
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitem", { name: "Pin", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(lastActions).toBeFocused();
  await pane.evaluate(el => { el.scrollTop = 600; });
  await page.getByRole("radio", { name: "Status", exact: true }).click();
  await expect.poll(() => pane.evaluate(el => el.scrollTop)).toBe(0);
  await page.getByRole("radio", { name: "Space", exact: true }).click();
  await expect.poll(() => pane.evaluate(el => el.scrollTop)).toBe(600);
  await page.getByRole("button", { name: "Open Spaces" }).click();
  await page.getByRole("region", { name: "Spaces list" }).getByRole("button", { name: /sample-app/ }).click();
  await expect.poll(() => inboxViewport(page).evaluate(el => el.scrollTop)).toBe(0);
  await inboxViewport(page).evaluate(el => { el.scrollTop = 300; });
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  await expect.poll(() => inboxViewport(page).evaluate(el => el.scrollTop)).toBe(600);
  await page.getByRole("button", { name: "Open Spaces" }).click();
  await page.getByRole("region", { name: "Spaces list" }).getByRole("button", { name: /sample-app/ }).click();
  await expect.poll(() => inboxViewport(page).evaluate(el => el.scrollTop)).toBe(300);
});

test.describe("long Markdown with the real service worker", () => {
  test.use({ serviceWorkers: "allow" });
  test("the parser is available offline before any long message has been opened", async ({ page, context }) => {
    await installScopedStream(page);
    await open(page, "t-run");
    await send(page, "t-run", { type: "tasks", tasks, historyThrough: 0 });
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await context.setOffline(true);
    await event(page, "t-run", 1, "## Offline Markdown\n\n" + "Offline **formatted** paragraph.\n\n".repeat(180));
    await expect(page.getByRole("heading", { name: "Offline Markdown", exact: true })).toHaveCount(1);
    await expect(page.locator("strong").filter({ hasText: "formatted" })).toHaveCount(180);
  });
});
