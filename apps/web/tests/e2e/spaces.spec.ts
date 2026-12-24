import { test, expect, type Page } from "@playwright/test";
import { repos, tasks } from "../fixtures.mjs";
import { assertViewportLocked, captureForReview, expectKeyboardClearance } from "./_helpers";
import { compactActivityTime } from "../../src/format";
import { spaceActivities, spaceActivitySummary } from "../../src/space-context";
import type { TaskState } from "@palmagent/shared";

test.use({ serviceWorkers: "block" });
const fixtureRepos = [
  { ...repos[0], id: "main", name: "Palmagent", path: "/spaces/customer-experience/palmagent" },
  { ...repos[0], id: "other", name: "Palmagent", path: "/spaces/experiments/palmagent" },
  { ...repos[0], id: "long", name: "a-very-long-space-name-that-must-never-widen-the-phone-screen", path: "/spaces/long-space" },
];
const fixtureTasks = [
  { ...tasks[0], taskId: "main-task", repoId: "main", title: "Review Space navigation", branch: undefined, worktreePath: undefined },
  { ...tasks[0], taskId: "work", repoId: "main", title: "Worktree task", branch: "feature/navigation", worktreePath: "/spaces/customer-experience/palmagent/.worktrees/navigation" },
  { ...tasks[0], taskId: "other-task", repoId: "other", title: "Separate Space task", branch: undefined, worktreePath: undefined },
];
async function setup(page: Page, path = "/", snapshot: TaskState[] = fixtureTasks) {
  await page.route("**/api/repos", route => route.fulfill({ json: { repos: fixtureRepos } }));
  await page.route("**/api/stream*", route => route.fulfill({ contentType: "text/event-stream", body: `data: ${JSON.stringify({ type: "tasks", tasks: snapshot })}\n\n` }));
  await page.goto(path);
}
const mainSpace = (page: Page) => page.getByRole("region", { name: "Spaces list" }).getByRole("button", { name: /customer-experience/ });

test("Space activity groups counts once and preserves summary priorities and archived exclusion", () => {
  const snapshot = [
    { ...tasks[0], repoId: "main", status: "awaiting_input", lastActivityAt: 1 },
    { ...tasks[0], repoId: "main", status: "awaiting_approval", lastActivityAt: 2 },
    { ...tasks[0], repoId: "main", status: "running", lastActivityAt: 3 },
    { ...tasks[0], repoId: "main", status: "queued", lastActivityAt: 4 },
    { ...tasks[0], repoId: "main", status: "archived", lastActivityAt: 999999 },
    { ...tasks[0], repoId: "other", status: "queued", lastActivityAt: 5 },
    { ...tasks[0], repoId: "idle", status: "idle", lastActivityAt: 60000 },
  ] as TaskState[];
  const activities = spaceActivities(snapshot);
  expect(activities.get("main")).toEqual({ latest: 4, attention: 2, running: 1, queued: 1 });
  expect(spaceActivitySummary(activities.get("main"))).toBe("2 need attention · 1 working");
  expect(spaceActivitySummary(activities.get("other"))).toBe("1 queued");
  expect(spaceActivitySummary(activities.get("idle"))).toBe("");
  expect(compactActivityTime(activities.get("idle")!.latest, { now: 120000, ago: true })).toBe("1m ago");
  expect(spaceActivitySummary(activities.get("missing"))).toBe("No tasks yet");
});

test("Spaces search distinguishes repositories with the same name", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 });
  await setup(page);
  await expect(page.getByRole("heading", { name: /^Tasks(?: Reconnecting…)?$/, level: 1 })).toBeVisible();
  const task = page.getByTestId("inbox-content").getByRole("button", { name: /^Separate Space task/ });
  await expect(task).toContainText("experiments/Palmagent");
  await expect(task).not.toContainText(" · Palmagent");
  await page.getByRole("button", { name: "Open Spaces" }).click();
  await expect(page).toHaveURL(/#\/spaces$/);
  const search = page.getByRole("searchbox", { name: "Search Spaces" });
  await expect(search).not.toBeFocused();
  await expect(page.getByRole("region", { name: "Spaces list" }).getByRole("button")).toHaveCount(3);
  await expect(page.getByText(fixtureRepos[0].path, { exact: true })).toHaveCount(0);
  await expect(mainSpace(page)).toContainText("customer-experience");
  await expect(mainSpace(page)).not.toContainText("customer-experience/palmagent");
  await search.fill("experiments");
  await expect(page.getByRole("region", { name: "Spaces list" }).getByRole("button")).toHaveCount(1);
  await search.fill("not-found");
  await expect(page.getByText("No Spaces found", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("button", { name: "Tasks", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByTestId("inbox-content").getByText("Separate Space task", { exact: true })).toBeVisible();
  await assertViewportLocked(page);
});

test("Space scope survives reload and search is restored when returning to the list", async ({ page }) => {
  const query = "shared search phrase";
  await setup(page, "/", [
    { ...fixtureTasks[0], pinnedAt: 1 },
    { ...fixtureTasks[1], prompt: query },
    { ...fixtureTasks[2], prompt: query },
  ]);
  await page.getByRole("button", { name: "Open Spaces" }).click();
  await mainSpace(page).click();
  const content = page.getByTestId("inbox-content");
  const pinned = content.getByRole("region", { name: "Pinned tasks" });
  await expect(pinned.getByRole("button", { name: "Review Space navigation Needs input", exact: true })).toBeVisible();
  const needsInput = content.getByRole("region", { name: "Needs input", exact: true });
  await expect(needsInput.getByRole("button", { name: "Worktree task", exact: true })).toBeVisible();
  await expect(content.locator("time")).toHaveCount(0);
  await expect(page.getByText("Separate Space task", { exact: true })).toHaveCount(0);
  const search = page.getByRole("searchbox", { name: "Search tasks" });
  await search.fill(query);
  await expect(content.getByRole("status")).toHaveText("1 task found");
  await expect(content.getByText("Worktree task", { exact: true })).toBeVisible();
  await expect(content.getByText("Separate Space task", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(mainSpace(page)).toBeFocused();
  await mainSpace(page).press("Enter");
  await expect(search).toHaveValue(query);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Palmagent", exact: true, level: 1 })).toBeVisible();
  await expect(page.getByText("Separate Space task", { exact: true })).toHaveCount(0);
});

test("Worktree filters stay within a Space and new tasks have an explicit target", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("pref:dispatch-repo", "other"));
  await setup(page, "/#/spaces/main");
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Task filters" });
  await expect(dialog.getByRole("button", { name: "Close filters" })).toBeFocused();
  await dialog.getByRole("combobox", { name: "Worktree" }).click();
  await page.getByRole("option", { name: "feature/navigation", exact: true }).click();
  await dialog.getByRole("button", { name: "Done", exact: true }).click();
  await expect(page.getByRole("button", { name: "Clear Worktree filter" })).toContainText("feature/navigation");
  await expect(page.getByText("Review Space navigation", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Dispatch new task" }).click();
  await expect(page).toHaveURL(/#\/new\/space\/main$/);
  await expect(page.getByRole("combobox", { name: "Space", exact: true })).toContainText("customer-experience");
  await page.getByRole("textbox", { name: "Prompt", exact: true }).fill("Preserve this draft");
  await page.getByRole("combobox", { name: "Space", exact: true }).click();
  await page.getByRole("option", { name: /experiments/ }).click();
  await expect(page.getByRole("textbox", { name: "Prompt", exact: true })).toHaveValue("Preserve this draft");
});

test("Space information owns full paths and explicit terminal scope", async ({ page }) => {
  const queries: string[] = [];
  await page.route("**/api/terminals*", route => {
    queries.push(new URL(route.request().url()).searchParams.get("repoId") ?? "all");
    return route.fulfill({ json: { terminals: [], capabilities: { available: true, persistent: true } } });
  });
  await setup(page, "/#/spaces/main");
  await page.getByRole("button", { name: "Space details" }).click();
  const dialog = page.getByRole("dialog", { name: "Palmagent" });
  await expect(dialog.getByText(fixtureRepos[0].path, { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Terminals", exact: true }).click();
  await expect(page).toHaveURL(/#\/terminals\/repo\/main$/);
  await expect.poll(() => queries.includes("main")).toBe(true);
});

test("missing Space cannot silently fall back to another execution target", async ({ page }) => {
  await setup(page, "/#/spaces/missing");
  await expect(page.getByText(/This Space is no longer connected/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Dispatch new task" })).toBeDisabled();
  await page.goto("/#/new/space/missing");
  await expect(page.getByRole("combobox", { name: "Space", exact: true })).toHaveText(/Choose a Space/);
});

test("neutral new tasks require a Space, then preserve the unassigned draft", async ({ page }) => {
  await setup(page, "/#/new");
  await page.getByRole("textbox", { name: "Prompt", exact: true }).fill("Choose the target explicitly");
  await expect(page.getByRole("button", { name: "Send now", exact: true })).toBeDisabled();
  await page.getByRole("combobox", { name: "Space", exact: true }).click();
  await page.getByRole("option", { name: /customer-experience/ }).click();
  await expect(page.getByRole("textbox", { name: "Prompt", exact: true })).toHaveValue("Choose the target explicitly");
  await expect(page.getByRole("button", { name: "Send now", exact: true })).toBeEnabled();
});

test("Space drafts restore separately and switching cannot overwrite a saved draft without a choice", async ({ page }) => {
  await setup(page, "/#/new/space/main");
  await page.getByRole("textbox", { name: "Prompt", exact: true }).fill("Main draft");
  await page.goto("/#/new/space/other");
  await expect(page.getByRole("textbox", { name: "Prompt", exact: true })).toHaveValue("");
  await page.getByRole("textbox", { name: "Prompt", exact: true }).fill("Other draft");
  await page.getByRole("combobox", { name: "Space", exact: true }).click();
  await page.getByRole("option", { name: /customer-experience/ }).click();
  await expect(page.getByRole("dialog", { name: "A draft is already saved in this Space" })).toBeVisible();
  await page.getByRole("button", { name: "Open saved draft", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Prompt", exact: true })).toHaveValue("Main draft");
  await page.goto("/#/new/space/other");
  await expect(page.getByRole("textbox", { name: "Prompt", exact: true })).toHaveValue("Other draft");
});

test("switching Spaces retains attachments and requires a choice before replacing a draft", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("draft:dispatch-prompt:other", "Saved target draft"));
  await setup(page, "/#/new/space/main");
  await page.getByRole("textbox", { name: "Prompt", exact: true }).fill("Draft with an image");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Add attachments" }).click();
  await page.getByRole("menuitem", { name: "Photos" }).click();
  await (await chooser).setFiles({ name: "draft.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64") });
  await expect(page.getByAltText("attachment 1")).toBeVisible();
  await page.getByRole("combobox", { name: "Space", exact: true }).click();
  await page.getByRole("option", { name: /experiments/ }).click();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page).toHaveURL(/#\/new\/space\/main$/);
  await expect(page.getByAltText("attachment 1")).toBeVisible();
  await page.getByRole("combobox", { name: "Space", exact: true }).click();
  await page.getByRole("option", { name: /experiments/ }).click();
  await page.getByRole("button", { name: "Replace saved draft with current draft", exact: true }).click();
  await expect(page).toHaveURL(/#\/new\/space\/other$/);
  await expect(page.getByRole("textbox", { name: "Prompt", exact: true })).toHaveValue("Draft with an image");
  await expect(page.getByAltText("attachment 1")).toBeVisible();
  await page.goto("/#/new/space/main");
  await expect(page.getByRole("textbox", { name: "Prompt", exact: true })).toHaveValue("Draft with an image");
  await expect(page.getByAltText("attachment 1")).toBeVisible();
});

test("a pre-Spaces update checkpoint restores the prompt and attached image together", async ({ page }) => {
  await setup(page, "/#/new");
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("palmagent-screen-state", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("checkpoints");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("checkpoints", "readwrite");
      tx.objectStore("checkpoints").put({ route: "#/new", created: Date.now(), screen: { scroll: [] }, values: {
        "pref:dispatch-repo": "main",
        "draft:dispatch-prompt": "Draft from before Spaces",
        "images:#/new": [{ mediaType: "image/png", data: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", width: 1, height: 1 }],
      } }, "legacy-space-draft");
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    sessionStorage.setItem("palmagent:screen-checkpoint", "legacy-space-draft");
  });
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Space", exact: true })).toContainText("customer-experience");
  await expect(page.getByRole("textbox", { name: "Prompt", exact: true })).toHaveValue("Draft from before Spaces");
  await expect(page.getByAltText("attachment 1")).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("draft:dispatch-prompt"))).toBeNull();
});

async function expectMobileSearchLayout(page: Page) {
  const tabs = page.getByRole("navigation", { name: "Quick navigation" });
  const form = page.getByRole("search", { name: "Search Spaces" });
  await expect(tabs).toBeInViewport({ ratio: 1 });
  await expect.poll(async () => {
    const bar = await tabs.boundingBox();
    const field = await form.boundingBox();
    const list = await page.getByRole("region", { name: "Spaces list" }).boundingBox();
    return !!bar && !!field && !!list && list.y + list.height <= field.y + 1
      && Math.abs(field.y + field.height - bar.y) <= 1 && Math.abs(bar.y + bar.height - page.viewportSize()!.height) <= 1;
  }).toBe(true);
}

for (const width of [320]) test(`mobile search stays reachable below the list and above the keyboard at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 780 });
  await setup(page, "/#/spaces");
  const search = page.getByRole("searchbox", { name: "Search Spaces" });
  const form = page.getByRole("search", { name: "Search Spaces" });
  await expect(search).not.toBeFocused();
  await expectMobileSearchLayout(page);
  await search.tap();
  await search.fill("experiments");
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport, "height", { configurable: true, value: 420 });
    window.visualViewport!.dispatchEvent(new Event("resize"));
  });
  await expect.poll(async () => { const r = (await form.boundingBox())!; return r.y + r.height; }).toBeLessThanOrEqual(420);
  await expect(search).toBeFocused();
  await expectKeyboardClearance(form.getByRole("group"));
  await expect(page.getByRole("region", { name: "Spaces list" }).getByRole("button")).toHaveCount(1);
  const clear = page.getByRole("button", { name: "Clear Space search" });
  await expect(clear).toBeInViewport({ ratio: 1 });
  expect(await clear.evaluate(el => el.closest('[data-slot="input-group"]') !== null)).toBe(true);
  await clear.tap();
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
  await expect(page.getByRole("button", { name: "Close Space search" })).toHaveCount(0);
  await search.press("Escape");
  await expect(search).not.toBeFocused();
  const last = page.getByRole("region", { name: "Spaces list" }).getByRole("button").last();
  await last.scrollIntoViewIfNeeded();
  await expect.poll(async () => { const row = (await last.boundingBox())!; return row.y + row.height - (await form.boundingBox())!.y; }).toBeLessThanOrEqual(1);
  await search.tap();
  await search.fill("Palmagent");
  await search.press("Enter");
  await expect(search).toHaveValue("Palmagent");
  await expect(search).not.toBeFocused();
  await page.setViewportSize({ width, height: 420 });
  await assertViewportLocked(page);
});

test("a scrolled Space cannot be opened between the desktop title and search", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 280 });
  await page.goto("/#/all-spaces");
  const list = page.getByRole("region", { name: "Spaces list" });
  const first = list.getByRole("button").first();
  const search = (await page.getByRole("searchbox", { name: "Search Spaces" }).boundingBox())!;
  const gap = search.y - 4;
  const viewport = page.locator("[data-radix-scroll-area-viewport]").filter({ has: list });
  const row = (await first.boundingBox())!;
  await viewport.evaluate((el, offset) => { el.scrollTop = offset; }, row.y + row.height / 2 - gap);
  await expect.poll(async () => (await first.boundingBox())!.y).toBeLessThan(gap);
  const x = search.x + search.width / 2;
  expect(await list.evaluate((el, point) => el.contains(document.elementFromPoint(point.x, point.y)), { x, y: gap })).toBe(false);
  await page.mouse.click(x, gap);
  await expect(page).toHaveURL(/#\/all-spaces$/);
  await first.focus();
  await expect(first).toBeInViewport({ ratio: 1 });
});

test("desktop search stays above the list and resizing preserves the same query and input", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await setup(page, "/#/spaces");
  const search = page.getByRole("searchbox", { name: "Search Spaces" });
  const all = page.getByRole("region", { name: "Spaces list" });
  const sidebar = page.getByRole("complementary", { name: "Space navigation" });
  await expect(sidebar.getByRole("region", { name: "Spaces list" })).toBeVisible();
  await expect(all).toHaveCount(1);
  await expect(page.getByTestId("inbox-content")).toBeVisible();
  const box = (await search.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual((await all.boundingBox())!.y);
  await search.fill("experiments");
  await expect(all.getByRole("button")).toHaveCount(1);
  await page.setViewportSize({ width: 360, height: 780 });
  await expect(search).toHaveCount(1);
  await expect(search).toHaveValue("experiments");
  await expectMobileSearchLayout(page);
  await search.press("Escape");
  await expect(search).toHaveValue("experiments");
  await expect(search).not.toBeFocused();
  await assertViewportLocked(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(sidebar.getByRole("searchbox")).toHaveValue("experiments");
  const match = all.getByRole("button", { name: /experiments/ });
  await search.press("ArrowDown");
  await expect(match).toBeFocused();
  await match.press("Escape");
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
  await search.fill("experiments");
  await search.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  await expect(page).toHaveURL(/#\/spaces$/);
  await search.press("Enter");
  await expect(match).toHaveAttribute("aria-current", "page");
  await expect(page.getByTestId("inbox-content").getByText("Separate Space task", { exact: true })).toBeVisible();
  await sidebar.getByRole("button", { name: "All Spaces", exact: true }).click();
  await expect(sidebar.getByRole("searchbox")).toHaveCount(0);
  await expect(search).toHaveValue("experiments");
  await page.goBack();
  await expect(all.getByRole("button", { name: /experiments/ })).toHaveAttribute("aria-current", "page");
  await page.goBack();
  await expect(page.getByTestId("inbox-content").getByText("Worktree task", { exact: true })).toBeVisible();
  await sidebar.getByRole("button", { name: "Tasks", exact: true }).click();
  await expect(page).toHaveURL(/#\/new\/space\/main$/);
  await sidebar.getByRole("button", { name: "Collapse navigation" }).click();
  await page.getByRole("button", { name: "All tasks", exact: true }).click();
  await page.getByRole("button", { name: "Open Spaces", exact: true }).click();
  await expect(all).toBeVisible();
  await expect(page.getByTestId("inbox-content")).toHaveCount(0);
});

test("Space groups separate same-name Spaces and retain tasks from disconnected Spaces", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 });
  await setup(page, "/", fixtureTasks.map(task => ({ ...task, status: "running" })));
  await page.getByRole("radio", { name: "Space", exact: true }).click();
  for (const qualifier of ["customer-experience", "experiments"]) {
    const group = page.getByRole("region", { name: new RegExp(`Palmagent.*${qualifier}.*tasks`) });
    await expect(group).toBeVisible();
    await expect(group.getByRole("button", { name: /New task in/ })).toBeEnabled();
  }
  await assertViewportLocked(page);
  await page.route("**/api/repos", route => route.fulfill({ json: { repos: [] } }));
  await page.reload();
  const content = page.getByTestId("inbox-content");
  await expect(content.getByRole("button", { name: /^Actions for / })).toHaveCount(fixtureTasks.length);
  await expect(content.getByRole("button", { name: /New task in/ })).toHaveCount(0);
  await expect(content.getByRole("region", { name: /Unavailable Space/ })).toHaveCount(2);
});

for (const width of [320]) test(`unified filters preserve search and compose status with Worktree at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 780 });
  await setup(page, "/#/spaces/main");
  const trigger = page.getByRole("button", { name: /^Filters(?:,|$)/ });
  await expect(trigger).toHaveAccessibleName("Filters");
  await expect(page.getByRole("combobox")).toHaveCount(0);
  await captureForReview(page, `unified-filters-default-${width}.png`);
  const search = page.getByRole("searchbox", { name: "Search tasks" });
  await search.fill("task");
  await trigger.click();
  const sheet = page.getByRole("dialog", { name: "Task filters" });
  await sheet.getByRole("combobox", { name: "Status", exact: true }).click();
  await page.getByRole("option", { name: "Needs input", exact: true }).click();
  await sheet.getByRole("combobox", { name: "Worktree" }).click();
  await page.getByRole("option", { name: "feature/navigation", exact: true }).click();
  await captureForReview(page, `unified-filters-panel-${width}.png`);
  await sheet.getByRole("button", { name: "Done", exact: true }).click();
  await expect(sheet).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAccessibleName("Filters, 2 active");
  await expect(page.getByText("1 task found", { exact: true })).toBeVisible();
  await expect(page.getByTestId("inbox-content").getByText("Worktree task", { exact: true })).toBeVisible();
  await expect(page.getByTestId("inbox-content").getByText("Review Space navigation", { exact: true })).toHaveCount(0);
  await expect(page.getByTestId("inbox-content").getByText("Separate Space task", { exact: true })).toHaveCount(0);
  await captureForReview(page, `unified-filters-active-${width}.png`);
  await page.getByRole("button", { name: "Clear status filter" }).click();
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAccessibleName("Filters, 1 active");
  await expect(page.getByRole("button", { name: "Clear Worktree filter" })).toBeVisible();
  await expect(search).toHaveValue("task");
  await search.fill("Separate Space task");
  await page.getByRole("button", { name: "Clear search", exact: true }).click();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
  await search.fill("Review Space navigation");
  await page.getByRole("button", { name: "Clear filters", exact: true }).click();
  await expect(page.getByRole("button", { name: "Filters", exact: true })).toBeFocused();
  await expect(search).toHaveValue("Review Space navigation");
  await expect(page.getByText("Review Space navigation", { exact: true })).toBeVisible();
  await search.fill("task");
  await trigger.click();
  await sheet.getByRole("combobox", { name: "Worktree" }).click();
  await page.getByRole("option", { name: "feature/navigation", exact: true }).click();
  await sheet.getByRole("button", { name: "Clear all filters" }).click();
  await expect(sheet.getByRole("combobox", { name: "Status", exact: true })).toContainText("All statuses");
  await expect(sheet.getByRole("combobox", { name: "Worktree" })).toContainText("All Worktrees");
  await sheet.getByRole("button", { name: "Done", exact: true }).click();
  await expect(trigger).toHaveAccessibleName("Filters");
  await expect(search).toHaveValue("task");
  await expect(page.getByRole("button", { name: "Clear Worktree filter" })).toHaveCount(0);
  await assertViewportLocked(page);
});
