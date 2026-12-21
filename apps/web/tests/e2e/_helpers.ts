import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";

// The load-bearing mobile-layout invariant this whole app is built around
// (index.css): the *document* must never scroll — only the inner overflow panes
// do — and nothing may widen it past the viewport. Asserting it on every view
// catches the recurring class of regressions directly:
//   - horizontal overflow from long content inside Radix ScrollArea
//   - document vertical scroll from a broken dynamic-viewport lock
export async function assertViewportLocked(page: Page): Promise<void> {
  const { hOverflow, vSlack } = await page.evaluate(() => {
    const d = document.documentElement;
    const s = document.scrollingElement ?? d;
    return { hOverflow: d.scrollWidth - d.clientWidth, vSlack: s.scrollHeight - s.clientHeight };
  });
  // ≤1px absorbs sub-pixel dvh rounding; anything more is a real overflow.
  expect(hOverflow, "document overflows horizontally — content is wider than the viewport").toBeLessThanOrEqual(1);
  expect(
    vSlack,
    "document scrolls vertically — the viewport lock is broken (only inner panes should scroll)",
  ).toBeLessThanOrEqual(1);
}

// A field can fit inside the viewport while its focus outline touches the keyboard.
export async function expectKeyboardClearance(frame: Locator) {
  await expect.poll(() => frame.evaluate(el => {
    const style = getComputedStyle(el);
    const edge = el.getBoundingClientRect().bottom + parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
    return window.visualViewport!.height - edge;
  }), { message: "Leave visible space between the focus outline and the keyboard" }).toBeGreaterThanOrEqual(10);
}

export async function openSessionDetails(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Task actions", exact: true }).click();
  await page.getByRole("menuitem", { name: "Session details", exact: true }).click();
}

// Diagnostic captures are for manual review, not assertions in the CI gate.
export async function captureForReview(page: Page, filename: string): Promise<void> {
  const directory = process.env.VISUAL_REVIEW_DIR;
  if (!directory) return;
  await mkdir(directory, { recursive: true });
  await page.screenshot({ path: join(directory, filename) });
}
