import { test, expect, type Page } from "@playwright/test";
import { colorPairs, contrast } from "../../src/design-system/contrast";
import { assertViewportLocked } from "./_helpers";

test.use({ serviceWorkers: "block" });

async function openSettings(page: Page) {
  if ((page.viewportSize()?.width ?? 360) < 768) await page.getByRole("button", { name: "Open navigation", exact: true }).click();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Settings", exact: true });
  await expect(dialog).toBeVisible();
  return dialog;
}

test("an existing update checkpoint restores native settings scroll into the new viewport", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 400 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Tasks", exact: true })).toBeVisible();
  await page.evaluate(async () => {
    const id = "settings-scroll-upgrade";
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open("palmagent-screen-state", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("checkpoints");
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const transaction = db.transaction("checkpoints", "readwrite");
        // Previous clients recorded the inbox followed by four native settings panes.
        transaction.objectStore("checkpoints").put({ route: location.hash, created: Date.now(),
          values: { "settings:open": true, "settings:section": "general" },
          screen: { scroll: [0, 120, 0, 0, 0].map(top => ({ top, left: 0 })) } }, id);
        transaction.oncomplete = () => { db.close(); resolve(); };
        transaction.onerror = () => { db.close(); reject(transaction.error); };
      };
    });
    sessionStorage.setItem("palmagent:screen-checkpoint", id);
  });
  await page.reload();
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  await expect(settings).toBeVisible();
  const viewport = settings.locator('[data-slot="settings-scroll"]:visible [data-radix-scroll-area-viewport]');
  await expect.poll(() => viewport.evaluate(el => el.scrollTop)).toBe(120);
  // The restored rows must not show through or receive taps between the glass controls.
  const accounts = settings.getByRole("button", { name: "Coding accounts", exact: true });
  const header = (await settings.locator("header").boundingBox())!;
  const row = (await accounts.boundingBox())!;
  const y = header.y + header.height / 2;
  await viewport.evaluate((el, delta) => { el.scrollTop += delta; }, row.y + row.height / 2 - y);
  await expect(accounts).not.toBeInViewport();
  await page.touchscreen.tap(header.x + header.width * 0.28, y);
  await expect(settings).toBeVisible();
  await assertViewportLocked(page);
});

// Exercise the built CSS, including the HTML brand injection and variable aliases.
async function checkThemeContrast(page: Page) {
  const pairs = await page.evaluate(pairs => {
    const styles = getComputedStyle(document.documentElement);
    const read = (key: string) => styles.getPropertyValue("--pds-" + key).trim();
    return pairs.map(({ ink, fill, minimum }) => ({
      names: ink + " on " + fill, fg: read(ink), bg: read(fill), minimum,
    }));
  }, colorPairs);
  for (const { names, fg, bg, minimum } of pairs) {
    expect(fg && bg, names).toBeTruthy();
    expect(contrast(fg, bg), names + " (" + fg + " on " + bg + ")").toBeGreaterThanOrEqual(minimum);
  }
}

test("mobile settings scroll, preserve preferences, and keep sign-out cancellable", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/");
  const settings = await openSettings(page);
  const search = settings.getByRole("searchbox", { name: "Search settings" });
  await search.fill("account");
  await expect(settings.getByRole("region", { name: "Experimental" })).toBeHidden();
  const accounts = settings.getByRole("button", { name: "Coding accounts", exact: true });
  await accounts.click();
  const add = page.getByRole("button", { name: "Add account for Codex" });
  await add.click();
  const name = page.getByRole("textbox", { name: "Account name" });
  await name.fill("Design team");
  const directory = page.getByRole("textbox", { name: "Login profile directory" });
  await directory.fill("/projects/design");
  await page.goBack();
  await expect(page.getByRole("alertdialog", { name: "Discard changes?" })).toBeVisible();
  // The prompt renders before the browser restores the history entry for the next Back.
  await expect.poll(() => page.evaluate(() => history.state?.__palmagentNavigation?.kind)).toBe("layer");
  await page.goBack();
  await expect(directory).toBeFocused();
  await expect(directory).toHaveValue("/projects/design");
  await expect(name).toHaveValue("Design team");
  await directory.clear();
  await name.clear();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(add).toBeFocused();
  await page.getByRole("button", { name: "Back to settings" }).click();
  await expect(accounts).toBeFocused();
  await expect(search).toHaveValue("account");
  await search.fill("missing setting");
  const empty = settings.getByText("No matching settings");
  await expect(empty).toBeVisible();
  await settings.getByRole("button", { name: "Clear settings search" }).click();
  await expect(empty).toBeHidden();
  await expect(search).toBeFocused();
  await expect(settings.getByRole("region", { name: "On this device" })).toBeVisible();
  const experimental = settings.getByRole("region", { name: "Experimental" });
  await expect(experimental).toBeVisible();
  await expect(experimental.getByRole("switch", { name: "Shake to dictate" })).toBeVisible();
  await expect(experimental.getByText("Auto-open games", { exact: true })).toBeVisible();
  await expect(settings.getByRole("region", { name: "Installation" })).toBeVisible();
  await assertViewportLocked(page);
  expect(await settings.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  const signOut = settings.getByRole("button", { name: "Sign out", exact: true });
  await signOut.scrollIntoViewIfNeeded();
  await expect(signOut).toBeInViewport();
  const appearance = settings.getByRole("combobox", { name: "Appearance" });
  await expect(page.locator("html")).toHaveClass(/dark/);
  await checkThemeContrast(page);
  await appearance.click();
  await page.getByRole("option", { name: "Light", exact: true }).click();
  await expect(appearance).toContainText("Light");
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await checkThemeContrast(page);
  await expect(settings.getByText("Output detail", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("radio", { name: "Verbose output" })).toHaveCount(0);
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "Stay" }).click();
  await expect(confirm).toHaveCount(0);
  await page.getByRole("button", { name: "Close settings" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.reload();
  await openSettings(page);
  await expect(appearance).toContainText("Light");
  await expect(page.getByRole("radio", { name: "Verbose output" })).toHaveCount(0);
});
