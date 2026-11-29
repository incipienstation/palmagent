import { test, expect, type Locator } from "@playwright/test";
import { assertViewportLocked, captureForReview } from "./_helpers";

test.use({ serviceWorkers: "block" });
async function settled(dialog: Locator) {
  await expect(dialog).toBeVisible();
  await dialog.evaluate(async el => {
    await Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {})));
  });
}

test("Settings fills the viewport, preserves scroll across resizing, and restores nested confirmation focus", async ({ page }) => {
  // Keep this viewport short enough to exercise scroll restoration with compact settings.
  await page.setViewportSize({ width: 1280, height: 568 });
  await page.goto("/?__theme=light");
  const trigger = page.getByRole("button", { name: "Settings", exact: true });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Settings", exact: true });
  await settled(dialog);
  const bounds = (await dialog.boundingBox())!;
  expect(bounds).toEqual({ x: 0, y: 0, width: 1280, height: 568 });
  const viewport = dialog.locator('[data-slot="settings-scroll"]:visible [data-radix-scroll-area-viewport]');
  await viewport.evaluate(el => { el.scrollTop = 100; });
  const scroll = await viewport.evaluate(el => el.scrollTop);
  expect(scroll).toBeGreaterThan(0);
  await captureForReview(page, "dialog-settings-desktop.png");
  await page.setViewportSize({ width: 360, height: 568 });
  await settled(dialog);
  expect(await dialog.boundingBox()).toEqual({ x: 0, y: 0, width: 360, height: 568 });
  expect(await viewport.evaluate(el => el.scrollTop)).toBeCloseTo(scroll, 0);
  await page.setViewportSize({ width: 1280, height: 568 });
  await settled(dialog);
  expect(await viewport.evaluate(el => el.scrollTop)).toBeCloseTo(scroll, 0);
  const updates = dialog.getByRole("button", { name: "Updates", exact: true });
  await updates.scrollIntoViewIfNeeded();
  const beforeDetail = await viewport.evaluate(el => el.scrollTop);
  await updates.click();
  await expect(page.getByRole("heading", { name: "Updates", exact: true })).toBeFocused();
  await page.getByRole("button", { name: "Back to settings" }).click();
  await expect(updates).toBeFocused();
  expect(await viewport.evaluate(el => el.scrollTop)).toBeCloseTo(beforeDetail, 0);
  const signOut = dialog.getByRole("button", { name: "Sign out", exact: true });
  await signOut.click();
  const alert = page.getByRole("alertdialog");
  await settled(alert);
  await expect(alert.getByRole("button", { name: "Stay", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(alert).toHaveCount(0);
  await expect(signOut).toBeFocused();
  await dialog.getByRole("button", { name: "Close settings" }).click();
  await expect(trigger).toBeFocused();
  await assertViewportLocked(page);
});
