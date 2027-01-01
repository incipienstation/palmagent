import { installReadStreams, changeRead } from "./_read-streams";
import { installScopedStream } from "./_scoped-stream";
import { test, expect, type Page } from "@playwright/test";
import type { AccountLimits } from "@palmagent/shared";
import { assertViewportLocked } from "./_helpers";

// Route fixtures also intercept reads invalidated by SSE. A separate check
// exercises network-only account reads through the real service worker.
test.use({ serviceWorkers: "block" });

const now = Date.UTC(2030, 0, 1, 12);
const reset = now + 100 * 60_000;
const claude: AccountLimits = {
  agent: "claude", state: "ready", checkedAt: now,
  fiveHour: { usedPercent: 28, resetsAt: reset }, sevenDay: { usedPercent: 62, resetsAt: now + 3 * 86400000 },
  modelLimits: [{ name: "Fixture model", window: { usedPercent: 95, resetsAt: now + 86400000 } }], extraUsage: { usedPercent: 12 },
};
const codex: AccountLimits = {
  agent: "codex", state: "ready", checkedAt: now, buckets: [
    { id: "codex", name: "Codex", primary: { usedPercent: 21, windowMinutes: 10080, resetsAt: reset } },
    { id: "fixture-bucket", name: "Fixture bucket", primary: { usedPercent: 0, windowMinutes: 300, resetsAt: reset }, secondary: { usedPercent: 100, windowMinutes: 10080, resetsAt: now + 86400000 }, credits: { unlimited: false, balance: "12.5" } },
  ],
};
async function show(page: Page, report: AccountLimits, id = report.agent === "claude" ? "t-idle-rich" : "t-run-charts") {
  await installReadStreams(page);
  await page.clock.install({ time: now });
  await page.route(`**/api/tasks/${id}/account-limits`, route => route.fulfill({ json: report }));
  await page.goto(`/#/task/${id}`);
  return page.getByRole("button", { name: "Usage details" });
}

test("missing percentages stay unknown and expired windows await a fresh report", async ({ page }) => {
  const meter = await show(page, { ...claude, fiveHour: { usedPercent: null, resetsAt: reset }, sevenDay: { usedPercent: 90, resetsAt: now - 1000 } });
  await expect(meter).toHaveAccessibleDescription("5h Unknown · Weekly Awaiting refresh");
  await meter.click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByText("Remaining unknown")).toBeVisible();
  await expect(sheet.getByText("Awaiting refresh")).toBeVisible();
  await expect(sheet.getByText("Reset time passed")).toBeVisible();
});

test("the reset countdown advances locally and SSE replaces old quota numbers", async ({ page }) => {
  // Control the invalidation boundary: the real stream's initial quota frame
  // can otherwise arrive after the HTTP fixture switches to the newer report.
  await installScopedStream(page);
  const meter = await show(page, claude);
  await expect(meter).toHaveAccessibleDescription(/72% left/);
  await page.route("**/api/tasks/t-idle-rich/account-limits", route => route.fulfill({ json: { ...claude, checkedAt: now + 60000, fiveHour: { usedPercent: 40, resetsAt: reset } } }));
  await page.clock.fastForward(60000);
  await expect(meter).toHaveAccessibleDescription(/72% left/);
  await changeRead(page, "/api/stream?task=t-idle-rich&details=summary");
  await expect(meter).toHaveAccessibleDescription(/60% left/);
  await meter.click();
  await expect(page.getByRole("dialog").getByText("Resets in 1h 39m")).toBeVisible();
  await expect(page.getByRole("dialog").getByText("60% left")).toBeVisible();
  await expect(page.getByRole("dialog").getByText("72% left")).toHaveCount(0);
});

test("switching tasks clears the previous account report while the new read is pending", async ({ page }) => {
  const meter = await show(page, claude);
  await expect(meter).toHaveAccessibleDescription(/72% left/);
  let complete!: () => void;
  const pending = new Promise<void>(resolve => { complete = resolve; });
  await page.route("**/api/tasks/t-run-charts/account-limits", async route => { await pending; await route.fulfill({ json: codex }); });
  await page.evaluate(() => { location.hash = "#/task/t-run-charts"; });
  await expect(meter).toHaveAccessibleDescription("Checking limits…");
  complete();
  await expect(meter).toHaveAccessibleDescription(/79% left/);
});

test.describe("account limits with the real service worker", () => {
  test.use({ serviceWorkers: "allow" });
  test("offline reads never reuse a cached account allowance", async ({ page, context }) => {
    await page.goto("/");
    await page.evaluate(() => navigator.serviceWorker.ready);
    await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
    await page.evaluate(async () => {
      const cache = await caches.open("api");
      await cache.put("/api/tasks/t-run/account-limits", new Response(JSON.stringify({ agent: "claude", state: "ready", checkedAt: Date.now(), fiveHour: { usedPercent: 0, resetsAt: null }, modelLimits: [] }), {
        headers: { "content-type": "application/json" },
      }));
    });
    const online = await page.evaluate(async () => (await fetch("/api/tasks/t-run/account-limits")).json());
    expect(online.fiveHour.usedPercent).toBe(28);
    await context.setOffline(true);
    const offline = await page.evaluate(async () => {
      try { return await (await fetch("/api/tasks/t-run/account-limits")).json(); } catch { return null; }
    });
    expect(offline).toBeNull();
  });
});

test("low allowance shows its reset, but expired or stale readings never show a live warning", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 600 });
  const report = { ...claude, fiveHour: { usedPercent: 95, resetsAt: reset } };
  const meter = await show(page, report);
  const warning = page.getByRole("status").filter({ hasText: "5h 5% left · Resets in 1h 40m" });
  await expect(warning).toBeVisible();
  const box = (await warning.boundingBox())!;
  const composer = page.getByRole("group", { name: "Message composer", exact: true });
  expect(box.y + box.height).toBeLessThanOrEqual((await composer.boundingBox())!.y);
  const action = (await meter.boundingBox())!;
  expect(Math.min(action.width, action.height)).toBeGreaterThanOrEqual(44);
  await assertViewportLocked(page);
  await page.route("**/api/tasks/t-idle-rich/account-limits", route => route.fulfill({ json: report }));
  await page.clock.fastForward(390000);
  await expect(meter).toHaveAccessibleDescription(/Outdated/);
  await expect(page.getByRole("status").filter({ hasText: /5h .*left/ })).toHaveCount(0);
  await meter.click();
  await expect(page.getByRole("dialog").getByText(/These limits are outdated/)).toBeVisible();
});
