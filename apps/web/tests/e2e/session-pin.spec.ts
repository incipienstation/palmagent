import { test, expect, type Page } from "@playwright/test";
import { assertViewportLocked, captureForReview } from "./_helpers";

const title = "Wire the web QA harness";
const path = "/api/tasks/t-idle-rich/pin";
async function toggle(page: Page, label: string, action: "Pin" | "Unpin") {
  await page.getByRole("button", { name: label, exact: true }).click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

test.afterEach(async ({ request }) => {
  await request.patch(path, { data: { pinned: false } });
  await request.patch("/api/tasks/t-idle-interrupted/pin", { data: { pinned: false } });
});

for (const width of [360]) test(`pin syncs list, detail and navigation at ${width}px and survives reload`, async ({ page, context }) => {
  await page.setViewportSize({ width, height: 780 });
  await page.goto("/");
  const other = await context.newPage();
  await other.goto("/#/task/t-idle-rich");
  await expect(other.getByRole("heading", { name: title, exact: true })).toBeVisible();
  await toggle(page, `Actions for ${title}`, "Pin");
  await expect(page.getByRole("region", { name: "Pinned tasks" }).getByText(title, { exact: true })).toBeVisible();
  await other.getByRole("button", { name: "Task actions", exact: true }).click();
  await expect(other.getByRole("menuitem", { name: "Unpin", exact: true })).toBeVisible();
  await other.keyboard.press("Escape");
  await page.reload();
  if (width < 768) await page.getByRole("button", { name: "Open navigation" }).click();
  const pinned = page.getByRole("region", { name: "Pinned", exact: true });
  await expect(pinned.getByRole("button", { name: title, exact: true })).toBeVisible();
  const navigation = width < 768 ? page.getByRole("dialog") : page.getByRole("complementary", { name: "Space navigation" });
  await expect(navigation.getByRole("button", { name: title, exact: true })).toHaveCount(1);
  await assertViewportLocked(page);
  await pinned.getByRole("button", { name: title, exact: true }).click();
  await expect(page).toHaveURL(/task\/t-idle-rich$/);
  await toggle(other, "Task actions", "Unpin");
  await page.getByRole("button", { name: "Task actions", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Pin", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  if (width < 768) await page.getByRole("button", { name: "Open navigation" }).click();
  await expect(pinned).toHaveCount(0);
  await expect(navigation.getByRole("button", { name: title, exact: true })).toBeVisible();
});

test("failed pin rolls back and blocks duplicate requests while pending", async ({ page }) => {
  await page.goto("/#/task/t-idle-rich");
  let release: () => void = () => {};
  const pending = new Promise<void>(resolve => { release = resolve; });
  let requests = 0;
  await page.route(`**${path}`, async route => {
    requests++;
    await pending;
    await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "Try again." }) });
  });
  await toggle(page, "Task actions", "Pin");
  await page.getByRole("button", { name: "Task actions", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Unpin", exact: true })).toBeDisabled();
  await page.keyboard.press("Escape");
  expect(requests).toBe(1);
  release();
  await expect(page.getByText("Couldn't update this pin", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Task actions", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Pin", exact: true })).toBeEnabled();
});


test("pinned tasks keep their order across grouping, collapse, search and reload", async ({ page, request }) => {
  await page.goto("/");
  await request.patch("/api/tasks/t-idle-interrupted/pin", { data: { pinned: true } });
  await request.patch(path, { data: { pinned: true } });
  const content = page.getByTestId("inbox-content");
  const group = content.getByRole("region", { name: "Pinned tasks" });
  const header = group.getByRole("button", { name: /Pinned ·/ });
  const rows = group.locator("[data-swipe-surface]");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText(otherTitle);
  await expect(rows.last()).toContainText(title);
  await expect(rows.last()).not.toContainText("Done");
  await expect(content.getByRole("region").nth(0)).toHaveAccessibleName("Pinned tasks");
  await expect(content.getByRole("region").nth(1)).toHaveAccessibleName("Needs input");
  await expect(content.getByRole("region", { name: "Done", exact: true }).getByRole("button", { expanded: true })).toBeVisible();
  await captureForReview(page, "tasks-pinned-expanded.png");
  await header.press("Enter");
  await expect(header).toBeFocused();
  await expect(content.getByText(title, { exact: true })).toHaveCount(0);
  await page.reload();
  await expect(header).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("radio", { name: "Space", exact: true }).click();
  await expect(content.getByRole("region").first()).toHaveAccessibleName("Pinned tasks");
  const search = page.getByRole("searchbox", { name: "Search tasks" });
  await search.fill("Wire the web");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(title);
  await search.fill("");
  await expect(header).toHaveAttribute("aria-expanded", "false");
  await header.click();
  await expect(content.getByText(title, { exact: true })).toHaveCount(1);
  await page.getByRole("button", { name: "Open navigation" }).click();
  const pinned = page.getByRole("region", { name: "Pinned", exact: true });
  await expect(pinned.locator("[data-pinned-task] button[draggable]").nth(0)).toHaveText("Interrupted across a deploy");
  await expect(pinned.locator("[data-pinned-task] button[draggable]").nth(1)).toHaveText(title);
  await page.getByRole("button", { name: "Close navigation" }).click();
  await page.getByRole("searchbox", { name: "Search tasks" }).fill("Wire the web");
  await expect(page.getByRole("button", { name: /^Actions for / })).toHaveCount(1);
  await page.getByRole("searchbox", { name: "Search tasks" }).fill("");
  await page.getByRole("button", { name: "Open Spaces" }).click();
  await page.getByRole("region", { name: "Spaces list" }).getByRole("button", { name: /notes/ }).click();
  await expect(page.getByRole("button", { name: `Actions for ${title}`, exact: true })).toHaveCount(0);
  await expect(page.getByRole("img", { name: "Pinned", exact: true })).toHaveCount(0);
});

const otherTitle = "Interrupted across a deploy";
async function seedPins(page: Page) {
  await page.request.patch(path, { data: { pinned: true } });
  await page.request.patch("/api/tasks/t-idle-interrupted/pin", { data: { pinned: true } });
}
const pinRows = (page: Page) => page.getByRole("region", { name: "Pinned", exact: true }).locator("[data-pinned-task] button[draggable]");

for (const width of [360]) test(`pin reorder menu preserves focus, syncs and persists at ${width}px`, async ({ page, context }) => {
  await page.setViewportSize({ width, height: 780 });
  await seedPins(page);
  await page.goto("/");
  if (width < 768) await page.getByRole("button", { name: "Open navigation" }).click();
  const other = await context.newPage();
  await other.setViewportSize({ width: 1280, height: 780 });
  await other.goto("/");
  const trigger = page.getByRole("button", { name: `Session actions for ${otherTitle}`, exact: true });
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem", { name: "Move down", exact: true })).toBeDisabled();
  await page.getByRole("menuitem", { name: "Move up", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(pinRows(page)).toHaveText([otherTitle, title]);
  await expect(trigger).toBeFocused();
  await expect(pinRows(other)).toHaveText([otherTitle, title]);
  await assertViewportLocked(page);
  await page.reload();
  if (width < 768) await page.getByRole("button", { name: "Open navigation" }).click();
  await expect(pinRows(page)).toHaveText([otherTitle, title]);
  await page.getByRole("button", { name: `Session actions for ${otherTitle}`, exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Move up", exact: true })).toBeDisabled();
  await page.getByRole("menuitem", { name: "Move down", exact: true }).click();
  await expect(pinRows(page)).toHaveText([title, otherTitle]);
  await expect(page).toHaveURL(/\/$/);
});

test("managing another session keeps the open conversation and unsent draft", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 780 });
  await page.goto("/#/task/t-idle-interrupted");
  const message = page.getByRole("textbox", { name: "Message", exact: true });
  await message.fill("Still editing");
  const trigger = page.getByRole("button", { name: `Session actions for ${title}`, exact: true });
  await trigger.press("Enter");
  await page.getByRole("menuitem", { name: "Pin", exact: true }).press("Enter");
  await expect(pinRows(page)).toHaveText([title]);
  await expect(trigger).toBeFocused();
  await trigger.press("Enter");
  await expect(page.getByRole("menuitem", { name: "Unpin", exact: true })).toBeEnabled();
  await expect(page.getByRole("menuitem", { name: "Move up" })).toHaveCount(0);
  await page.getByRole("menuitem", { name: "Archive", exact: true }).press("Enter");
  await expect(page.getByRole("alertdialog")).toContainText(title);
  await page.getByRole("button", { name: "Keep", exact: true }).click();
  await expect(trigger).toBeFocused();
  await expect(page).toHaveURL(/task\/t-idle-interrupted$/);
  await expect(message).toHaveValue("Still editing");
});

test("dragging a pin saves its position without opening the chat", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 780 });
  await seedPins(page);
  await page.goto("/");
  const rows = pinRows(page);
  await expect(rows).toHaveText([title, otherTitle]);
  await rows.nth(1).dragTo(rows.nth(0), { targetPosition: { x: 30, y: 4 } });
  await expect(rows).toHaveText([otherTitle, title]);
  await expect(page.getByRole("status").filter({ hasText: "Pinned chat order saved." })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  await page.reload();
  await expect(rows).toHaveText([otherTitle, title]);
});

for (const lostResponse of [false, true]) test(`pin reorder reconciles ${lostResponse ? "a lost response" : "a failed save"} and blocks duplicate moves`, async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 780 });
  await seedPins(page);
  await page.goto("/");
  let release: () => void = () => {};
  const pending = new Promise<void>(resolve => { release = resolve; });
  let requests = 0;
  await page.route("**/api/tasks/*/pin-position", async route => {
    requests++;
    await pending;
    if (lostResponse) await route.fetch();
    await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "Try again." }) });
  });
  await page.getByRole("button", { name: `Session actions for ${otherTitle}`, exact: true }).click();
  await page.getByRole("menuitem", { name: "Move up", exact: true }).click();
  await expect(pinRows(page)).toHaveText([otherTitle, title]);
  await page.getByRole("button", { name: `Session actions for ${title}`, exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Move up", exact: true })).toBeDisabled();
  await page.keyboard.press("Escape");
  expect(requests).toBe(1);
  release();
  await expect(page.getByText("Couldn't reorder pinned chats", { exact: true })).toBeVisible();
  await expect(pinRows(page)).toHaveText(lostResponse ? [otherTitle, title] : [title, otherTitle]);
});
