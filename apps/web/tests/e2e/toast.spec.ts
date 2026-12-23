import { test, expect, type Page } from "@playwright/test";
import { assertViewportLocked } from "./_helpers";

// These flows start with a previously used Space; first-use selection is covered in spaces.spec.ts.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("pref:dispatch-repo", "repo-app"));
});

test.use({ serviceWorkers: "block" });

const toastSelector = '[data-testid="toast"][data-front="true"][data-removed="false"]';
const currentToast = (page: Page) => page.locator(toastSelector);

// A failed send belongs to the restored draft. A failed Stop has no draft.
async function stopError(page: Page, message: string) {
  await page.route("**/api/tasks/t-run/stop", route => route.fulfill({ status: 503, json: { error: message } }));
  await page.goto("/#/task/t-run");
  await page.getByRole("button", { name: "Stop", exact: true }).tap();
  await expect(currentToast(page)).toContainText(message);
  await page.getByLabel("Message", { exact: true }).fill("Review the changes.");
}

async function assertClearOfComposer(page: Page, selector: string) {
  await expect.poll(async () => {
    const feedback = await page.locator(selector).boundingBox();
    const composer = await page.getByRole("group", { name: "Message composer", exact: true }).boundingBox();
    return composer!.y - feedback!.y - feedback!.height;
  }).toBeGreaterThanOrEqual(0);
  const send = page.getByRole("button", { name: /^Send now$/ });
  // Draft growth and keyboard resize commit asynchronously. Require reachability
  // while feedback is still visible, so automatic dismissal cannot satisfy it.
  await expect.poll(() => send.evaluate((el, selector) => {
    const feedback = document.querySelector(selector);
    const r = el.getBoundingClientRect();
    return Boolean(feedback?.getClientRects().length)
      && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  }, selector)).toBe(true);
}

for (const source of ["send", "stop"]) test(`${source} errors clear the composer with both keyboard resize models`, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 });
  const message = "The connection was interrupted. Your draft is still here. Try again when connected.";
  const selector = source === "send" ? '[role="alert"]' : toastSelector;
  const feedback = page.locator(selector);
  const input = page.getByLabel("Message", { exact: true });
  const draft = "A taller draft\n".repeat(6);
  if (source === "send") {
    await page.route("**/api/tasks/t-idle-rich/messages", route => route.fulfill({ status: 503, json: { error: message } }));
    await page.goto("/#/task/t-idle-rich");
    await input.fill(draft);
    await page.getByRole("button", { name: "Send now", exact: true }).tap();
    await expect(feedback).toContainText(message);
    await expect(input).toHaveValue(draft);
    await expect(currentToast(page)).toHaveCount(0);
  } else {
    await stopError(page, message);
    await assertClearOfComposer(page, selector);
    await input.fill(draft);
  }
  await assertClearOfComposer(page, selector);
  await expect(feedback).toBeInViewport({ ratio: 1 });
  // Android resizes the layout viewport and Safari can resize only the visual one.
  await page.setViewportSize({ width: 320, height: 480 });
  await assertClearOfComposer(page, selector);
  await expect(feedback).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 320, height: 780 });
  await page.evaluate(() => {
    Object.defineProperty(window.visualViewport, "height", { configurable: true, value: 480 });
    window.visualViewport!.dispatchEvent(new Event("resize"));
  });
  await assertClearOfComposer(page, selector);
  expect((await feedback.boundingBox())!.y).toBeGreaterThanOrEqual(0);
  await assertViewportLocked(page);
  if (source === "send") {
    await input.fill("Edited draft");
    await expect(feedback).toHaveCount(0);
    await expect(input).toHaveValue("Edited draft");
  }
});

test("toast dismisses after a downward touch swipe", async ({ page, context }) => {
  await stopError(page, "Please try again.");
  await assertClearOfComposer(page, toastSelector);
  const toast = currentToast(page);
  await toast.click({ trial: true });
  const box = (await toast.boundingBox())!;
  const cdp = await context.newCDPSession(page);
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
  for (const dy of [5, 10, 20, 30]) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ ...point, y: point.y + dy }] });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ ...point, y: point.y + 65 }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  // A swipe must dismiss promptly, before the error toast's automatic expiry.
  await expect(page.getByTestId("toast")).toHaveCount(0, { timeout: 1500 });
});
