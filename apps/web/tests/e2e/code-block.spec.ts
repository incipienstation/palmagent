import { test, expect, type Page } from "@playwright/test";
import { installScopedStream, open, send } from "./_scoped-stream";
import { assertViewportLocked } from "./_helpers";

test.use({ serviceWorkers: "block" });
const source = 'const message = "<script>alert(1)</script>";\nconsole.log(message);\n';
async function reply(page: Page, text: string, running = false) {
  await installScopedStream(page);
  const taskId = running ? "t-run" : "t-idle-rich";
  await open(page, taskId);
  await send(page, taskId, { type: "tasks", tasks: [], historyThrough: 0 });
  await send(page, taskId, { type: "event", event: { taskId, agent: "claude", ts: 1, kind: "assistant_text",
    payload: { text, messageId: "code-reply" } } }, 1);
  return taskId;
}
test("static code is highlighted, contained and copied exactly", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { configurable: true,
    value: { writeText: async (text: string) => { Object.assign(window, { copiedCode: text }); } } }));
  await reply(page, '```js filename="example.js"\n' + source + '```');
  const frame = page.locator("[data-code-block]");
  await expect(frame).toBeVisible();
  const keyword = frame.getByText("const", { exact: true });
  await expect(keyword).toBeVisible();
  await expect(frame.locator("pre code")).toHaveText(source);
  await expect(frame.locator("script")).toHaveCount(0);
  const wrap = frame.getByRole("button", { name: "Wrap lines" });
  await wrap.click();
  await expect(wrap).toHaveAttribute("aria-pressed", "true");
  const code = frame.getByLabel("Code", { exact: true });
  expect(await code.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await frame.getByRole("button", { name: "Copy code", exact: true }).click();
  await expect(frame.getByRole("button", { name: "Code copied", exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as Window & { copiedCode?: string }).copiedCode)).toBe(source);
  const expand = frame.getByRole("button", { name: "Expand code" });
  await expand.click();
  const viewer = page.getByRole("dialog");
  await expect(viewer.getByRole("button", { name: "Wrap lines" })).toHaveAttribute("aria-pressed", "true");
  await expect(viewer.locator("pre code")).toHaveText(source);
  await page.keyboard.press("Escape");
  await expect(expand).toBeFocused();
  const dark = await keyword.evaluate(el => getComputedStyle(el).color);
  expect(dark).not.toBe(await frame.locator("pre code").evaluate(el => getComputedStyle(el).color));
  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(() => keyword.evaluate(el => getComputedStyle(el).color)).not.toBe(dark);
  await assertViewportLocked(page);
});
test("unfinished code streams without losing text or the copy control", async ({ page }) => {
  const id = await reply(page, "```ts\nconst answer =", true);
  await expect(page.locator("[data-slot=code-block-title]")).toHaveText("ts");
  await expect(page.locator("[data-code-block] pre")).toContainText("const answer =");
  const copy = page.getByRole("button", { name: "Copy code", exact: true });
  await copy.focus();
  await send(page, id, { type: "event", event: { taskId: id, agent: "claude", ts: 2, kind: "assistant_text",
    payload: { text: " 42;\n```", messageId: "code-reply" } } }, 2);
  await expect(page.locator("[data-code-block] pre")).toHaveText("const answer = 42;\n");
  await expect(copy).toHaveCount(1);
  await expect(copy).toBeFocused();
});
test("unknown, unlabelled and large code remain readable; clipboard failure is recoverable", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { configurable: true,
    value: { writeText: async () => { throw new Error("Clipboard unavailable"); } } }));
  const large = source + 'x'.repeat(21_000);
  await reply(page, '```unknown\n' + source + '```\n\n```\nplain\n```\n\n```js\n' + large + '\n```');
  const frames = page.locator("[data-code-block]");
  await expect(frames).toHaveCount(3);
  await expect(frames.nth(1).locator("[data-slot=code-block-title]")).toHaveText("Code");
  await expect(frames.first().locator("pre")).toHaveText(source);
  await expect(frames.nth(1).locator("pre")).toHaveText("plain\n");
  await expect(frames.last().locator("pre")).toHaveText(large);
  await frames.first().getByRole("button", { name: "Copy code", exact: true }).click();
  await expect(frames.first().getByRole("status").filter({ hasText: "Couldn’t copy" })).toBeVisible();
  await expect(frames.first().getByRole("button", { name: "Copy code", exact: true })).toBeEnabled();
  await assertViewportLocked(page);
});

for (const running of [false, true]) test(`Markdown keeps HTML literal and blocks executable links while ${running ? "streaming" : "complete"}`, async ({ page }) => {
  const html = '<img src=x onerror="window.markdownExecuted=true"><script>window.markdownExecuted=true</script>';
  await reply(page, `Literal List<T> and <Chart> remain visible.\n\n${html}\n\n[unsafe](javascript:alert%281%29)\n\n[safe](https://example.com)`, running);
  const transcript = page.getByRole("region", { name: "Session transcript", exact: true });
  await expect(transcript).toContainText("Literal List<T> and <Chart> remain visible.");
  await expect(transcript).toContainText(html);
  await expect(transcript.locator("script, img[onerror]")).toHaveCount(0);
  await expect(transcript.getByRole("link", { name: "safe", exact: true })).toHaveAttribute("href", "https://example.com");
  await expect(transcript.locator("a").filter({ hasText: /^unsafe$/ })).not.toHaveAttribute("href", /^javascript:/i);
  expect(await page.evaluate(() => (window as Window & { markdownExecuted?: boolean }).markdownExecuted)).toBeUndefined();
});

test("Markdown renders streamed LaTeX math, contains wide equations, and keeps single dollars literal", async ({ page }) => {
  const id = await reply(page, "Complexity $$O(n \\log n)$$ costs $10 to $20.\n\n$$\n\\sum_{k=1}^{n} \\frac{a_k}{b_k} = ", true);
  const transcript = page.getByRole("region", { name: "Session transcript", exact: true });
  await expect(transcript.locator(".katex").first()).toBeVisible();
  await send(page, id, { type: "event", event: { taskId: id, agent: "claude", ts: 2, kind: "assistant_text",
    payload: {
      text: "\\frac{a_1}{b_1} + \\frac{a_2}{b_2} + \\frac{a_3}{b_3} + \\frac{a_4}{b_4} + \\frac{a_5}{b_5} + \\frac{a_6}{b_6} + \\cdots + \\frac{a_n}{b_n}\n$$\n\n$$\\href{javascript:alert(1)}{click}$$",
      messageId: "code-reply",
    } } }, 2);
  const display = transcript.locator(".katex-display").first();
  await expect(display.locator(".katex")).toBeVisible();
  await expect(transcript).toContainText("costs $10 to $20.");
  await expect(transcript.locator('a[href^="javascript:"]')).toHaveCount(0);
  // KaTeX CSS hides the accessible MathML duplicate and keeps wide blocks scrollable inside the pane.
  await expect.poll(() => display.evaluate(el => {
    const mathml = el.querySelector(".katex-mathml");
    const rect = mathml?.getBoundingClientRect();
    return {
      mathmlClipped: !!rect && rect.height <= 2,
      scrollsInside: el.scrollWidth > el.clientWidth,
    };
  })).toEqual({ mathmlClipped: true, scrollsInside: true });
  await assertViewportLocked(page);
});
