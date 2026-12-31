import { test, expect, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { assertViewportLocked, captureForReview } from "./_helpers";
import { installScopedStream, open, send } from "./_scoped-stream";

test.use({ serviceWorkers: "block" });

const png = readFileSync(new URL("../../public/icon-512.png", import.meta.url));
async function expectImageDownload(page: Page, dialog: Locator, filename: string) {
  const button = dialog.getByRole("button", { name: "Download image", exact: true });
  await expect(button).toBeInViewport({ ratio: 1 });
  await dialog.evaluate(async el => {
    await Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {})));
  });
  const box = (await button.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(box.height).toBeGreaterThanOrEqual(44);
  const downloaded = page.waitForEvent("download");
  await button.focus();
  await page.keyboard.press("Enter");
  const download = await downloaded;
  expect(download.suggestedFilename()).toBe(filename);
  expect(await download.failure()).toBeNull();
  expect(readFileSync((await download.path())!)).toEqual(png);
  await expect(dialog).toBeVisible();
}

async function reply(page: Page, text: string, running = false) {
  await installScopedStream(page);
  await open(page, running ? "t-run-charts" : "t-idle-rich");
  const taskId = running ? "t-run-charts" : "t-idle-rich";
  await send(page, taskId, { type: "tasks", tasks: [], historyThrough: 0 });
  await send(page, taskId, { type: "event", event: {
    taskId, agent: "codex", ts: 1, kind: "assistant_text", payload: { text, phase: "final", messageId: "image-reply" },
  } }, 1);
  return taskId;
}

test("a visualize marker renders in the conversation and opens an interactive viewer", async ({ page }) => {
  const path = "/workspace/.palmagent/previews/task home.html";
  const marker = `\ue200visualize\ue202${JSON.stringify({ path })}\ue201`;
  await page.route("**/api/tasks/*/visualization?*", route => {
    expect(new URL(route.request().url()).searchParams.get("path")).toBe(path);
    return route.fulfill({ contentType: "text/html", body: '<button onclick="this.textContent=2">1</button>' });
  });
  await reply(page, [`Example: \`${marker}\``, marker, "After the preview."].join("\n\n"));
  const frame = page.locator("iframe");
  await expect(frame).toHaveCount(1);
  await expect(frame.contentFrame().getByRole("button", { name: "1" })).toBeVisible();
  await expect(page.getByText("After the preview.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Open visualization: task home.html" }).click();
  const dialog = page.getByRole("dialog", { name: "task home.html" });
  const viewer = dialog.locator("iframe");
  await expect(viewer).toHaveAttribute("sandbox", "allow-scripts");
  await viewer.contentFrame().getByRole("button", { name: "1" }).click();
  await expect(viewer.contentFrame().getByRole("button", { name: "2" })).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
  await assertViewportLocked(page);
});

test("a sandbox HTML link opens its message's interactive preview on demand", async ({ page }) => {
  await page.route("**/api/tasks/*/visualization?*", route => {
    const params = new URL(route.request().url()).searchParams;
    expect(params.get("path")).toBe("/mnt/data/report 1.html");
    expect(params.get("message")).toBe("1");
    return route.fulfill({ contentType: "text/html", body: '<button onclick="this.textContent=2">1</button>' });
  });
  await reply(page, "[Compare](sandbox:/mnt/data/report%201.html)");
  const trigger = page.getByRole("button", { name: "Compare" });
  await expect(trigger).toBeVisible();
  await expect(page.locator("iframe")).toHaveCount(0);
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "report 1.html" });
  const frame = dialog.locator("iframe");
  await expect(frame).toHaveAttribute("sandbox", "allow-scripts");
  await frame.contentFrame().getByRole("button", { name: "1" }).click();
  await expect(frame.contentFrame().getByRole("button", { name: "2" })).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(trigger).toBeFocused();
});

test("a saved PDF opens in the viewer and only saves to disk on request", async ({ page }) => {
  await page.setContent('<p>First</p><p style="break-before:page">Second</p>');
  const bytes = await page.pdf();
  const path = "/mnt/data/brief 1.pdf", revision = "b".repeat(64);
  const downloads: string[] = [];
  page.on("download", item => downloads.push(item.suggestedFilename()));
  await page.route("**/api/tasks/t-idle-rich/file-*?*", route => {
    const url = new URL(route.request().url());
    expect(url.searchParams.get("path")).toBe(path);
    expect(url.searchParams.get("message")).toBe("1");
    if (url.pathname.endsWith("/file-info")) {
      return route.fulfill({ json: { name: "brief 1.pdf", size: bytes.length, pdf: true, revision } });
    }
    expect(url.searchParams.get("revision")).toBe(revision);
    return route.fulfill({ contentType: "application/octet-stream", body: bytes });
  });
  await reply(page, "[Brief](sandbox:/mnt/data/brief%201.pdf)");
  await page.getByRole("button", { name: "Brief" }).click();
  const dialog = page.getByRole("dialog", { name: "brief 1.pdf" });
  await expect(dialog.getByRole("img", { name: "PDF page 1" })).toBeVisible();
  await dialog.getByRole("button", { name: "Next page" }).click();
  await expect(dialog.getByRole("img", { name: "PDF page 2" })).toBeVisible();
  expect(downloads).toEqual([]);
  const saving = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download file" }).click();
  expect(readFileSync((await (await saving).path())!)).toEqual(bytes);
});

test("a report link shows file details before an explicit download", async ({ page }) => {
  const pdfName = "보고서.pdf";
  const pdf = Buffer.from([0x25, 0x50, 0x44, 0x46, 0, 255]);
  const revision = "a".repeat(64);
  let downloads = 0;
  await page.route("**/api/tasks/t-idle-rich/file-info?*", route => route.fulfill({
    json: { name: pdfName, size: pdf.length, revision },
  }));
  await page.route("**/api/tasks/t-idle-rich/file-download?*", route => {
    downloads++;
    expect(new URL(route.request().url()).searchParams.get("revision")).toBe(revision);
    return route.fulfill({ contentType: "application/octet-stream", body: pdf });
  });
  await reply(page, `[Read the report](${pdfName})`);
  const report = page.getByRole("button", { name: "Read the report" });
  await report.click();
  const details = page.getByRole("dialog", { name: pdfName });
  await expect(details.getByText("PDF document · 6 B")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(report).toBeFocused();
  await report.press("Enter");
  const save = details.getByRole("button", { name: "Download file" });
  await expect(save).toBeVisible();
  expect(downloads).toBe(0);
  const saving = page.waitForEvent("download");
  await save.click();
  const saved = await saving;
  expect(saved.suggestedFilename()).toBe(pdfName);
  expect(readFileSync((await saved.path())!)).toEqual(pdf);
  await page.route("**/api/tasks/t-idle-rich/file-download?*", route => route.fulfill({ status: 409, json: { error: "Changed" } }));
  await save.click();
  await expect(details.getByRole("alert")).toContainText("This file changed");
  await details.getByRole("button", { name: "Close" }).click();
});

test("chat file links open at the referenced line and return focus to the conversation", async ({ page }) => {
  const reference = "[Inspect source](<src/sample%20file.ts:142>)";
  const contents = Array.from({ length: 200 }, (_, i) => i === 141 ? "<b>Selected source</b>" : `const row${i} = "${"x".repeat(45)}";`).join("\r\n") + "\r\n";
  const revision = "a".repeat(64);
  await page.route("**/api/tasks/t-idle-rich/file-info?*", route => {
    const path = new URL(route.request().url()).searchParams.get("path");
    return path === "src/sample file.ts" ? route.fulfill({ json: { name: "sample file.ts", size: contents.length, text: contents, revision } })
      : route.fulfill({ status: 404, json: { error: "File unavailable in this task directory" } });
  });
  await page.route("**/api/tasks/t-idle-rich/file-download?*", route => route.fulfill({
    headers: { "Content-Disposition": 'attachment; filename="sample file.ts"' },
    contentType: "application/octet-stream", body: contents,
  }));
  await reply(page, reference + "\n\n[Missing file](/workspace/moved.md#L2)");
  const trigger = page.getByRole("button", { name: "Inspect source" });
  await trigger.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "src/sample file.ts:142" });
  const viewport = dialog.getByLabel("File contents");
  await expect(viewport.locator(".token.keyword").first()).toHaveText("const");
  await expect.poll(() => viewport.evaluate(el => el.scrollWidth - el.clientWidth)).toBeGreaterThan(0);
  const block = dialog.locator("[data-code-block]");
  expect(await viewport.evaluate(el => el.clientWidth)).toBe(await block.evaluate(el => el.clientWidth));
  const header = block.locator("[data-slot=code-block-header]");
  await expect(header).toContainText("src/sample file.ts");
  const wrap = header.getByRole("button", { name: "Wrap lines" });
  await wrap.click();
  await expect(wrap).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => viewport.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await wrap.click();
  await expect.poll(() => viewport.evaluate(el => el.scrollWidth - el.clientWidth)).toBeGreaterThan(1);
  const downloading = page.waitForEvent("download");
  await header.getByRole("button", { name: "Download file" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("sample file.ts");
  expect(readFileSync((await download.path())!, "utf8")).toBe(contents);
  const copy = header.getByRole("button", { name: "Copy code" });
  const copyBounds = (await copy.boundingBox())!;
  expect(copyBounds.y + copyBounds.height).toBeLessThanOrEqual((await viewport.boundingBox())!.y);
  const selected = dialog.getByRole("mark");
  await expect(selected).toHaveText("<b>Selected source</b>");
  await expect(selected).toBeInViewport({ ratio: 1 });
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await copy.click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(contents);
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await page.getByRole("button", { name: "Missing file" }).click();
  const error = page.getByRole("alert");
  await expect(error.getByText("File unavailable in this task directory", { exact: true })).toBeVisible();
  await page.route("**/api/tasks/t-idle-rich/file-info?*", route => route.fulfill({
    json: { name: "moved.md", size: 0, revision },
  }));
  await error.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByRole("dialog").getByText("This file is empty.")).toBeVisible();
  await expect(error).toHaveCount(0);
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await assertViewportLocked(page);
});

for (const parser of ["static", "streaming", "long"] as const) {
  if (parser === "streaming") test(`${parser} Markdown opens dispatched generated images through the authenticated task endpoint`, async ({ page }) => {
    const path = "/provider/generated_images/11111111-1111-4111-8111-111111111111/comparison #1.png";
    await page.route("**/api/tasks/*/image?*", route => new URL(route.request().url()).searchParams.get("path") === path
      ? route.fulfill({ contentType: "image/png", body: png }) : route.fulfill({ status: 404 }));
    const encoded = path.replaceAll(" ", "%20").replaceAll("#", "%23");
    const taskId = await reply(page, [
      `![Generated comparison](${encoded})`,
      `[Open original](${encoded})`, `[Sandbox original](sandbox:${encoded})`, `[File original](file://${encoded})`,
      "[Remote original](https://example.invalid/image.png)", "[Unsafe original](javascript:alert%281%29)",
      "[Other local file](/workspace/readme.md)",
    ].join("\n\n"), parser === "streaming");
    const endpoint = `/api/tasks/${taskId}/image?${new URLSearchParams({ path, message: "1" })}`;
    await expect.poll(() => page.getByRole("img", { name: "Generated comparison" }).evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(512);
    for (const name of ["Open original", "Sandbox original", "File original"]) {
      await expect(page.getByRole("link", { name, exact: true })).toHaveAttribute("href", endpoint);
    }
    await expect(page.getByRole("link", { name: "Remote original" })).toHaveAttribute("href", "https://example.invalid/image.png");
    await expect(page.getByRole("button", { name: "Other local file" })).toBeVisible();
    await expect(page.getByText("Unsafe original", { exact: true })).toHaveAttribute("href", "");
    await assertViewportLocked(page);
  });

  if (parser === "static") test(`${parser} Markdown resolves sandbox images through the task image endpoint`, async ({ page }) => {
    const paths: string[] = [];
    await page.route("**/api/tasks/*/image?*", route => {
      const path = new URL(route.request().url()).searchParams.get("path")!;
      paths.push(path);
      return path === "/workspace/preview #1.png"
        ? route.fulfill({ contentType: "image/png", body: png })
        : route.fulfill({ status: 404, body: "unavailable" });
    });
    const taskId = await reply(page, [
      "![Sandbox preview](<sandbox:/workspace/preview%20%231.png>)",
      "![Missing sandbox file](sandbox:/mnt/data/missing.png)",
      "![Sandbox host](sandbox://example.invalid/preview.png)",
      "![Nested scheme](sandbox:https://example.invalid/preview.png)",
      "![Relative sandbox](sandbox:preview.png)",
    ].join("\n\n"), parser === "streaming");
    const preview = page.getByRole("button", { name: "Enlarge image: Sandbox preview" });
    await expect(preview).toBeVisible();
    await expect(preview.locator("img")).toHaveAttribute("src",
      `/api/tasks/${taskId}/image?${new URLSearchParams({ path: "/workspace/preview #1.png", message: "1" })}`);
    await expect.poll(() => preview.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(512);
    for (const label of ["Missing sandbox file", "Sandbox host", "Nested scheme", "Relative sandbox"]) {
      await expect(page.getByText(`Image unavailable: ${label}`, { exact: true })).toBeVisible();
    }
    expect(paths).toContain("/workspace/preview #1.png");
    expect(paths).toContain("/mnt/data/missing.png");
    expect(paths.every(path => ["/workspace/preview #1.png", "/mnt/data/missing.png"].includes(path))).toBe(true);
    await assertViewportLocked(page);
    await captureForReview(page, `sandbox-image-${parser}.png`);
    await preview.click();
    const dialog = page.getByRole("dialog", { name: "Sandbox preview", exact: true });
    await expect(dialog).toBeVisible();
    await dialog.evaluate(async el => {
      await Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => {})));
    });
    const close = dialog.getByRole("button", { name: "Exit image fullscreen", exact: true });
    const closeBox = (await close.boundingBox())!;
    expect(closeBox.width).toBeGreaterThanOrEqual(44);
    expect(closeBox.height).toBeGreaterThanOrEqual(44);
    await expect(close).toBeInViewport({ ratio: 1 });
    await expect.poll(() => dialog.getByRole("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(512);
  });

  test(`${parser} Markdown renders local images and opens an accessible preview`, async ({ page }) => {
    const requests: string[] = [];
    await page.route("**/api/tasks/*/image?*", route => {
      requests.push(route.request().url());
      return route.fulfill({ contentType: "image/png", body: png });
    });
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    const prefix = parser === "long" ? "<!--" + "x".repeat(4100) + "-->\n\n" : "";
    const taskId = await reply(page, prefix + "Here is the preview.\n\n![Preview](<images/preview #1.png>)", parser === "streaming");
    const preview = page.getByRole("button", { name: "Enlarge image: Preview" });
    await expect(preview).toBeVisible();
    await expect.poll(() => preview.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(512);
    expect(new URL(requests[0]).pathname).toBe(`/api/tasks/${taskId}/image`);
    expect(new URL(requests[0]).searchParams.get("path")).toBe("images/preview #1.png");
    await assertViewportLocked(page);
    await preview.click();
    const dialog = page.getByRole("dialog", { name: "Preview", exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("img")).toBeVisible();
    await assertViewportLocked(page);
    await expectImageDownload(page, dialog, "preview #1.png");
    await dialog.getByRole("button", { name: "Zoom in image" }).click();
    await expect.poll(() => imageTransform(page).then(value => value.scale)).toBeGreaterThan(1);
    await assertViewportLocked(page);
    await dialog.getByRole("button", { name: "Fit image" }).click();
    if (parser === "static") await page.evaluate(() => history.back());
    else await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(preview).toBeFocused();
    expect(errors).toEqual([]);
  });
}

test("native environment records do not become user bubbles or disturb a browser draft", async ({ page }) => {
  const taskId = await reply(page, "Local output remains visible.");
  const input = page.getByPlaceholder("Message Palmagent…");
  await input.fill("Unsent draft");
  const context = "<environment_context>\n<current_date>2026-01-01</current_date>\n</environment_context>";
  await send(page, taskId, { type: "event", event: { taskId, agent: "codex", ts: 2, kind: "status",
    payload: { subtype: "followup", source: "local", text: context } } }, 2);
  await send(page, taskId, { type: "event", event: { taskId, agent: "codex", ts: 3, kind: "status",
    payload: { subtype: "followup", source: "local", text: "Actual local input" } } }, 3);
  await expect(page.getByText("Actual local input", { exact: true })).toBeVisible();
  await expect(page.getByText(context, { exact: true })).toHaveCount(0);
  await expect(page.getByText("Local output remains visible.", { exact: true })).toBeVisible();
  await expect(input).toHaveValue("Unsent draft");
});

test("remote, file URL, and embedded tool images render, while unsafe sources stay inert", async ({ page }) => {
  await page.route("https://images.example.invalid/**", route => route.fulfill({ contentType: "image/png", body: png }));
  await page.route("**/api/tasks/*/image?*", route => route.fulfill({ contentType: "image/png", body: png }));
  const taskId = await reply(page, "![Remote](https://images.example.invalid/preview.png) ![Local](file:///workspace/preview.png) ![Unsafe](javascript:alert%281%29)");
  for (const label of ["Remote", "Local"]) {
    await expect.poll(() => page.getByRole("img", { name: label, exact: true }).evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(512);
  }
  await expect(page.getByText("Image unavailable: Unsafe", { exact: true })).toBeVisible();
  await send(page, taskId, { type: "event", event: { taskId, agent: "codex", ts: 2, kind: "tool_call",
    payload: { id: "preview", name: "view_image" } } }, 2);
  await send(page, taskId, { type: "event", event: { taskId, agent: "codex", ts: 3, kind: "tool_result",
    payload: { tool_use_id: "preview", content: "Image output" } } }, 3);
  await send(page, taskId, { type: "event", event: { taskId, agent: "codex", ts: 4, kind: "output_image",
    payload: { mediaType: "image/png", data: png.toString("base64"), tool_use_id: "preview" } } }, 4);
  await expect(page.getByRole("img", { name: "Session output" })).toHaveCount(0);
  await page.getByRole("button", { name: /^Activity/ }).click();
  await expect(page.getByRole("img", { name: "Session output" })).toHaveCount(0);
  await page.getByRole("button", { name: "Completed: view_image", exact: true }).click();
  const output = page.getByRole("button", { name: "Enlarge image: Session output" });
  await output.scrollIntoViewIfNeeded();
  await output.click();
  await expectImageDownload(page, page.getByRole("dialog", { name: "Session output" }), "image.png");
});

test("a generated result stays visible once and linked previews follow the complete paragraph", async ({ page }) => {
  const taskId = "t-idle-rich", path = "/projects/sample-app/.palmagent/worktrees/t-idle-rich/result.png";
  await installScopedStream(page);
  await page.route("**/api/tasks/*/image?*", route => route.fulfill({ contentType: "image/png", body: png }));
  await open(page, taskId);
  await send(page, taskId, { type: "tasks", tasks: [], historyThrough: 0 });
  await send(page, taskId, { type: "event", event: { taskId, agent: "codex", ts: 1, kind: "output_image",
    payload: { source: "message", path } } }, 1);
  const result = page.getByRole("img", { name: "Generated image" });
  await expect(result).toBeVisible();
  await send(page, taskId, { type: "event", event: { taskId, agent: "codex", ts: 2, kind: "assistant_text",
    payload: { text: `[Original](./result.png) · **[Screenshot](screenshots/capture.png)** · [Detail](screenshots/detail.png)`, phase: "final" } } }, 2);
  await expect(result).toBeVisible();
  await expect(page.getByRole("link", { name: "Original" })).toHaveAttribute("href", await result.getAttribute("src") as string);
  await expect(page.getByRole("img", { name: "Original" })).toHaveCount(0);
  const detail = page.getByRole("link", { name: "Detail" });
  const screenshot = page.getByRole("button", { name: "Enlarge image: Screenshot" });
  const second = page.getByRole("button", { name: "Enlarge image: Detail" });
  await expect(second).toBeVisible();
  await expect.poll(async () => {
    const [link, firstPreview, secondPreview] = await Promise.all([detail, screenshot, second].map(item => item.boundingBox()));
    return link && firstPreview && secondPreview && link.y + link.height <= firstPreview.y
      && firstPreview.y + firstPreview.height <= secondPreview.y;
  }).toBe(true);
  await screenshot.click();
  await expect(page.getByRole("dialog", { name: "Screenshot" })).toBeVisible();
});

test("failed images can be retried and linked images keep their destination", async ({ page }) => {
  let attempts = 0;
  await page.route("**/api/tasks/*/image?*", route => ++attempts === 1
    ? route.fulfill({ status: 404, body: "missing" }) : route.fulfill({ contentType: "image/png", body: png }));
  await reply(page, "![Generated preview](preview.png)\n\n[![Linked preview](linked.png)](https://example.invalid/details)");
  await expect(page.getByText("Image unavailable: Generated preview")).toBeVisible();
  await page.getByRole("button", { name: "Retry image" }).click();
  await expect.poll(() => page.getByRole("img", { name: "Generated preview" }).evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(512);
  const link = page.getByRole("link", { name: "Linked preview" });
  await expect(link).toHaveAttribute("href", "https://example.invalid/details");
  await expect(link.locator("button")).toHaveCount(0);
  await assertViewportLocked(page);
});

test.describe("image caching with the real service worker", () => {
  test.use({ serviceWorkers: "allow" });
  test("local previews never fall back to cached images while offline", async ({ page, context }) => {
  await page.goto("/");
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  for (const path of ["/api/tasks/t-idle-rich/image?path=preview.png", "/api/tasks/t-idle-rich/attachments/93db3f15-c90f-40b4-a28c-b0fd573a6d9f"]) {
  await page.evaluate(async ({ path, data }) => {
    const cache = await caches.open("api");
    await cache.put(path, new Response(Uint8Array.from(atob(data), c => c.charCodeAt(0)), { headers: { "Content-Type": "image/png" } }));
  }, { path, data: png.toString("base64") });
  await context.setOffline(true);
  const result = await page.evaluate(async path => { try { return (await fetch(path)).status; } catch { return null; } }, path);
  expect(result).toBeNull();
  await context.setOffline(false);
  }
});
});


for (const viewport of [{ width: 360, height: 780 }]) {
  test(`a four-photo message keeps its grid and opens the selected image after replay at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const taskId = "t-idle-rich", id = "93db3f15-c90f-40b4-a28c-b0fd573a6d9f";
    const path = `/api/tasks/${taskId}/attachments/${id}`;
    await page.route(`**${path}`, route => route.fulfill({ contentType: "image/png", body: png }));
    await installScopedStream(page);
    await open(page, taskId);
    const replay = async () => {
      await send(page, taskId, { type: "tasks", tasks: [], historyThrough: 0 });
      await send(page, taskId, { type: "event", event: { taskId, agent: "codex", ts: 1, kind: "status",
        payload: { subtype: "followup", text: "See the attached image(s).", imageOnly: true, images: 4,
          attachments: Array.from({ length: 4 }, () => ({ id, mediaType: "image/png", size: png.length })) } } }, 1);
    };
    await replay();
    const message = page.getByRole("group", { name: "Your message" }).filter({ has: page.getByAltText("Attached image 4") });
    const tiles = message.getByRole("button", { name: /Enlarge image/ });
    await expect(tiles).toHaveCount(4);
    await expect(message).not.toContainText("See the attached image(s).");
    const [first, second, third, fourth] = await tiles.evaluateAll(nodes => nodes.map(el => {
      const { x, y } = el.getBoundingClientRect(); return { x, y };
    }));
    expect(first.y).toBe(second.y); expect(third.y).toBe(fourth.y);
    expect(first.x).toBe(third.x); expect(second.x).toBe(fourth.x);
    expect(second.x).toBeGreaterThan(first.x); expect(third.y).toBeGreaterThan(first.y);
    const preview = tiles.nth(3);
    await expect(preview).toBeVisible();
    await expect(preview.locator("img")).toHaveAttribute("src", path);
    await expect.poll(() => preview.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(512);
    await preview.click();
    await expectImageDownload(page, page.getByRole("dialog", { name: "Attached image 4", exact: true }), "image.png");
    await page.getByRole("button", { name: "Previous image" }).click();
    await expect(page.getByRole("dialog", { name: "Attached image 3" })).toBeVisible();
    await page.getByRole("button", { name: "Next image" }).click();
    await expect(page.getByRole("dialog", { name: "Attached image 4" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(preview).toBeFocused();
    await page.reload();
    await expect.poll(() => page.evaluate(id => (window as unknown as { hasScopedStream(id: string): boolean }).hasScopedStream(id), taskId)).toBe(true);
    await replay();
    await expect(preview).toBeVisible();
    await expect.poll(() => preview.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(512);
    await assertViewportLocked(page);
  });
}

for (const width of [360]) {
  test(`expired attachments explain retention while missing images remain retryable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const expiredId = "93db3f15-c90f-40b4-a28c-b0fd573a6d9f";
    const missingId = "ad45ce67-5265-4b98-b601-8f80775ea7e2";
    let probes = 0;
    await page.route("**/api/tasks/*/attachments/*", route => {
      if (route.request().resourceType() === "fetch") probes++;
      return route.fulfill({ status: route.request().url().endsWith(expiredId) ? 410 : 404, body: "Unavailable" });
    });
    const taskId = await reply(page, "Images in this conversation");
    await send(page, taskId, { type: "event", event: { taskId, agent: "codex", kind: "status", ts: 2,
      payload: { subtype: "followup", text: "Saved images", attachments: [expiredId, missingId].map(id => ({ id, mediaType: "image/png", size: png.length })) } } }, 2);
    await expect(page.getByText("Image expired: Attached image 1", { exact: true })).toBeVisible();
    await expect(page.getByText("Image unavailable: Attached image 2", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Retry image", exact: true })).toHaveCount(1);
    await expect.poll(() => probes).toBe(2);
    await assertViewportLocked(page);
  });
}

async function imageTransform(page: Page) {
  return page.getByRole("dialog").getByRole("img").evaluate(img => {
    const matrix = new DOMMatrix(getComputedStyle(img.parentElement!).transform);
    return { scale: matrix.a, x: matrix.e, y: matrix.f };
  });
}

for (const viewport of [{ width: 360, height: 780 }]) {
  test(`image fullscreen fits, zooms, pans, and restores focus at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.route("**/api/tasks/*/image?*", route => route.fulfill({ contentType: "image/png", body: png }));
    await reply(page, "![Preview](preview.png)");
    const trigger = page.getByRole("button", { name: "Enlarge image: Preview" });
    for (const theme of ["dark"] as const) {
      await page.emulateMedia({ colorScheme: theme });
      await trigger.focus();
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog", { name: "Preview", exact: true });
      await expect.poll(async () => {
        const box = (await dialog.boundingBox())!;
        return Object.fromEntries(Object.entries(box).map(([key, value]) => [key, Math.round(value)]));
      }).toEqual({ x: 0, y: 0, ...viewport });
      const canvas = dialog.getByRole("region", { name: "Preview", exact: true });
      await expect(canvas).toBeVisible();
      await expect(dialog.getByRole("button", { name: "Zoom out image" })).toBeDisabled();
      await expect.poll(() => imageTransform(page)).toEqual({ scale: 1, x: 0, y: 0 });
      await canvas.focus();
      await page.keyboard.press("+");
      await expect.poll(async () => (await imageTransform(page)).scale).toBeGreaterThan(1);
      const zoomed = await imageTransform(page);
      const box = (await canvas.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 - 60, box.y + box.height / 2 - 40, { steps: 8 });
      await page.mouse.up();
      await expect.poll(async () => (await imageTransform(page)).x).toBeLessThan(zoomed.x - 20);
      await expect.poll(async () => (await imageTransform(page)).y).toBeLessThan(zoomed.y - 20);
      await dialog.getByRole("button", { name: "Fit image" }).click();
      await expect.poll(() => imageTransform(page)).toEqual({ scale: 1, x: 0, y: 0 });
      await captureForReview(page, `image-fullscreen-${viewport.width}-${theme}.png`);
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(trigger).toBeFocused();
      await trigger.click();
      await expect.poll(() => imageTransform(page)).toEqual({ scale: 1, x: 0, y: 0 });
      await dialog.getByRole("button", { name: "Exit image fullscreen" }).click();
      await expect(dialog).toHaveCount(0);
      await expect(trigger).toBeFocused();
      await assertViewportLocked(page);
    }
  });
}

test("native pinch and pan zoom only the fullscreen image", async ({ page, context }) => {
  await page.route("**/api/tasks/*/image?*", route => route.fulfill({ contentType: "image/png", body: png }));
  await reply(page, "![Preview](preview.png)");
  await page.getByRole("button", { name: "Enlarge image: Preview" }).click();
  const canvas = page.getByRole("region", { name: "Preview", exact: true });
  await expect(canvas).toBeVisible();
  const box = (await canvas.boundingBox())!;
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  const cdp = await context.newCDPSession(page);
  const points = (radius: number) => [{ x: x - radius, y, id: 0 }, { x: x + radius, y, id: 1 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: points(35) });
  for (let radius = 40; radius <= 90; radius += 10) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: points(radius) });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect.poll(async () => (await imageTransform(page)).scale).toBeGreaterThan(1.5);
  const pinched = await imageTransform(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, id: 0 }] });
  for (let delta = 10; delta <= 50; delta += 10) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x - delta, y: y - delta, id: 0 }] });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect.poll(async () => (await imageTransform(page)).x).toBeLessThan(pinched.x - 20);
  await expect.poll(async () => (await imageTransform(page)).y).toBeLessThan(pinched.y - 20);
  expect(await page.evaluate(() => window.visualViewport?.scale)).toBe(1);
  await page.getByRole("button", { name: "Fit image" }).click();
  await expect.poll(() => imageTransform(page)).toEqual({ scale: 1, x: 0, y: 0 });
  await cdp.detach();
});

test("inline images preserve transcript wheel and touch scrolling", async ({ page, context }) => {
  await page.route("**/api/tasks/*/image?*", route => route.fulfill({ contentType: "image/png", body: png }));
  await reply(page, Array.from({ length: 20 }, (_, i) => `Paragraph ${i}`).join("\n\n") + "\n\n![Preview](preview.png)");
  const trigger = page.getByRole("button", { name: "Enlarge image: Preview" });
  await trigger.scrollIntoViewIfNeeded();
  const transcript = page.locator('[data-radix-scroll-area-viewport][aria-label="Session transcript"]');
  const before = await transcript.evaluate(el => el.scrollTop);
  await trigger.hover();
  await page.mouse.wheel(0, -120);
  await expect.poll(() => transcript.evaluate(el => el.scrollTop)).toBeLessThan(before - 20);
  await trigger.scrollIntoViewIfNeeded();
  const beforeTouch = await transcript.evaluate(el => el.scrollTop);
  const box = (await trigger.boundingBox())!;
  const x = box.x + box.width / 2, y = box.y + 30;
  const cdp = await context.newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, id: 0 }] });
  for (let delta = 20; delta <= 100; delta += 20) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y + delta, id: 0 }] });
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect.poll(() => transcript.evaluate(el => el.scrollTop)).toBeLessThan(beforeTouch - 20);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await cdp.detach();
  await assertViewportLocked(page);
});

for (const width of [360]) {
  test(`image downloads report failures and retry without leaving the viewer at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    let downloads = 0;
    let release: (() => void) | undefined;
    await page.route("**/api/tasks/*/image?*", async route => {
      if (route.request().resourceType() !== "fetch") return route.fulfill({ contentType: "image/png", body: png });
      downloads++;
      if (downloads === 1) {
        await new Promise<void>(resolve => { release = resolve; });
        return route.fulfill({ status: 410, body: "Expired" });
      }
      return route.fulfill({ contentType: "image/png", body: png });
    });
    await reply(page, "![A long image title that must leave room for the download and close controls](<images/미리보기 #1.png>)");
    await page.getByRole("button", { name: /^Enlarge image:/ }).click();
    const dialog = page.getByRole("dialog");
    const url = page.url();
    await dialog.getByRole("button", { name: "Download image", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Downloading image" })).toBeDisabled();
    await expect.poll(() => downloads).toBe(1);
    release!();
    await expect(dialog.getByRole("alert")).toHaveText("Could not download image. Please try again.");
    await captureForReview(page, `image-download-error-${width}.png`);
    await expectImageDownload(page, dialog, "미리보기 #1.png");
    await expect(dialog.getByRole("alert")).toHaveCount(0);
    expect(page.url()).toBe(url);
    await expect(dialog.getByRole("button", { name: "Exit image fullscreen" })).toBeInViewport({ ratio: 1 });
    await assertViewportLocked(page);
  });
}

test("external images offer an original link without fetching across origins", async ({ page }) => {
  let fetches = 0;
  await page.route("https://images.example.invalid/**", route => {
    if (route.request().resourceType() === "fetch") fetches++;
    return route.fulfill({ contentType: "image/png", body: png });
  });
  await reply(page, "![External](https://images.example.invalid/original.png)");
  await page.getByRole("button", { name: "Enlarge image: External" }).click();
  const dialog = page.getByRole("dialog");
  const original = dialog.getByRole("link", { name: "Open original image" });
  await expect(original).toHaveAttribute("href", "https://images.example.invalid/original.png");
  await expect(original).toHaveAttribute("target", "_blank");
  await expect(original).toHaveAttribute("rel", "noopener noreferrer");
  await expect(dialog.getByRole("button", { name: "Download image" })).toHaveCount(0);
  expect(fetches).toBe(0);
});

test("closing the viewer cancels a pending image download", async ({ page }) => {
  let requested = false;
  let release: (() => void) | undefined;
  let downloads = 0;
  page.on("download", () => downloads++);
  await page.route("**/api/tasks/*/image?*", async route => {
    if (route.request().resourceType() === "fetch") {
      requested = true;
      await new Promise<void>(resolve => { release = resolve; });
    }
    await route.fulfill({ contentType: "image/png", body: png });
  });
  await reply(page, "![Preview](preview.png)");
  const trigger = page.getByRole("button", { name: "Enlarge image: Preview" });
  await trigger.click();
  await page.getByRole("button", { name: "Download image", exact: true }).click();
  await expect.poll(() => requested).toBe(true);
  const aborted = page.waitForEvent("requestfailed", request => request.resourceType() === "fetch" && request.url().includes("/image?"));
  await page.getByRole("button", { name: "Exit image fullscreen" }).click();
  await aborted;
  release!();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(page.getByRole("button", { name: "Download image", exact: true })).toBeEnabled();
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(downloads).toBe(0);
});
