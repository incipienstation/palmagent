import { test, expect, type Locator, type Page } from "@playwright/test";
import { tasks } from "../fixtures.mjs";
import { captureForReview, assertViewportLocked } from "./_helpers";
import { installScopedStream, send, type Harness } from "./_session-stream";
import { installInbox, send as sendInbox } from "./_inbox-stream";

test.use({ serviceWorkers: "block" });
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64");
const composer = (page: Page) => page.getByRole("group", { name: "Message composer", exact: true });

for (const width of [360]) test(`first send keeps the conversation and composer mounted at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 780 });
  await installScopedStream(page);
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let request: any;
  const task = { ...tasks.find(t => t.taskId === "t-run")!, prompt: "First message", title: undefined };
  await page.route("**/api/tasks", async route => {
    if (route.request().method() !== "POST") return route.continue();
    request = route.request().postDataJSON(); await gate;
    await route.fulfill({ status: 201, json: { task } });
  });
  await page.route("**/api/tasks/t-run/history*", route => route.fulfill({ json: { events: [], cursor: 0, before: null } }));
  await page.goto("/#/new/space/repo-app");
  await page.getByLabel("Prompt", { exact: true }).fill("First message");
  await page.getByLabel("Attach photos", { exact: true }).setInputFiles({ name: "image.png", mimeType: "image/png", buffer: png });
  await captureForReview(page, `palmagent-new-chat-draft-${width}.png`);
  const node = await composer(page).elementHandle();
  const input = await composer(page).getByRole("textbox").elementHandle();
  await page.getByRole("button", { name: "Send now", exact: true }).click();
  await expect(page.getByRole("group", { name: "Your message" })).toContainText("First message");
  const image = page.getByRole("img", { name: "Attached image 1", exact: true });
  await expect(image).toBeVisible();
  await image.evaluate((img: HTMLImageElement) => img.decode());
  const localSrc = await image.getAttribute("src");
  await expect(page.getByText("Sending attachments…", { exact: true })).toBeVisible();
  await expect(page.getByText("Working…", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Stop sending", exact: true })).toBeEnabled();
  await expect(page.getByText("Creating task…", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeEnabled();
  await expect(composer(page).getByRole("textbox")).toHaveValue("");
  await expect.poll(() => composer(page).evaluate(el => el.getBoundingClientRect().height)).toBe(54);
  const pendingBottom = await composer(page).evaluate(el => el.getBoundingClientRect().bottom);
  await captureForReview(page, `palmagent-new-chat-pending-${width}.png`);
  release();
  await expect(page).toHaveURL(/task\/t-run$/);
  await expect.poll(() => node!.evaluate(el => el === document.querySelector('[aria-label="Message composer"]'))).toBe(true);
  expect(await input!.evaluate(el => el === document.querySelector('textarea'))).toBe(true);
  await expect(page.getByRole("group", { name: "Your message" })).toHaveCount(1);
  await send(page, "t-run", { type: "tasks", tasks: [task], historyThrough: 0 });
  await expect(page.getByRole("heading", { name: task.prompt, exact: true })).toHaveCount(1);
  await expect(page.locator("header").getByRole("button", { name: task.prompt, exact: true })).toHaveCount(0);
  const id = "8a763360-febd-4f5f-943b-040b3bf26575";
  const path = `/api/tasks/t-run/attachments/${id}`;
  const storedRequest = page.waitForRequest(request => new URL(request.url()).pathname === path);
  let releaseImage!: () => void;
  const imageGate = new Promise<void>(resolve => { releaseImage = resolve; });
  await page.route(`**${path}`, async route => {
    await imageGate;
    await route.fulfill({ contentType: "image/png", body: png });
  });
  await send(page, "t-run", { type: "event", event: { taskId: "t-run", agent: task.agent, ts: 1, kind: "status",
    payload: { subtype: "dispatch", text: "First message", messageId: request.clientRequestId,
      attachments: [{ id, mediaType: "image/png", size: png.length, width: 1, height: 1 }] } } }, 1);
  try {
    await storedRequest;
    // Keep the decoded local pixels on screen while the stored image is loading.
    expect(await image.evaluate((img: HTMLImageElement) => [img.currentSrc, img.naturalWidth])).toEqual([localSrc, 1]);
  } finally { releaseImage(); }
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.currentSrc)).toBe(new URL(path, page.url()).href);
  await expect(page.getByRole("group", { name: "Your message" })).toHaveCount(1);
  await expect(page.getByRole("group", { name: "Your message" })).toContainText("First message");
  expect(await composer(page).evaluate(el => el.getBoundingClientRect().bottom)).toBeCloseTo(pendingBottom, 0);
  await expect(page.getByTestId("toast")).toHaveCount(0);
  await assertViewportLocked(page);
  await captureForReview(page, `palmagent-new-chat-${width}.png`);
  await page.getByRole("group", { name: "Header actions" }).getByRole("button", { name: "New task", exact: true }).click();
  await expect(page.getByLabel("Prompt", { exact: true })).toHaveValue("");
  await expect(page.getByRole("group", { name: "Your message" })).toHaveCount(0);
  await expect(page.getByText("What should we work on?", { exact: true })).toBeVisible();
});

test("unknown creation checks its ID before retry and never changes the submitted payload", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("pref:dispatch-model", JSON.stringify({ claude: "fixture-claude" }));
    localStorage.setItem("pref:dispatch-effort", JSON.stringify({ claude: "medium" }));
  });
  let releaseCatalog!: () => void;
  const catalog = new Promise<void>(resolve => { releaseCatalog = resolve; });
  await page.route("**/api/model-catalog?*", async route => { await catalog; await route.continue(); });
  const posts: any[] = []; const checks: string[] = [];
  await page.route("**/api/tasks", route => {
    if (route.request().method() !== "POST") return route.continue();
    posts.push(route.request().postDataJSON());
    return route.fulfill({ status: 503, json: { error: "Response lost" } });
  });
  await page.route(/\/api\/tasks\/t_[^/]+$/, route => {
    checks.push(route.request().url());
    return route.fulfill({ status: 404, json: { error: "Not found" } });
  });
  await page.goto("/#/new/space/repo-app");
  await page.getByLabel("Prompt", { exact: true }).fill("Keep this request");
  await page.getByLabel("Attach photos", { exact: true }).setInputFiles({ name: "image.png", mimeType: "image/png", buffer: png });
  await page.getByRole("button", { name: "Send now", exact: true }).click();
  await expect(page.getByText("Delivery unconfirmed", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Check status", exact: true }).click();
  await expect(page.getByText("Creation is not confirmed yet.", { exact: false })).toBeVisible();
  expect(posts).toHaveLength(1);
  expect(posts[0]).toMatchObject({ model: "fixture-claude", effort: "medium" });
  releaseCatalog();
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect.poll(() => posts.length).toBe(2);
  expect(posts[1]).toEqual(posts[0]); expect(checks).toHaveLength(2);
  await expect(page.getByRole("group", { name: "Your message" })).toHaveCount(1);
});

test("a lost response automatically reconnects to the created task without another POST", async ({ page }) => {
  let writes = 0; let id = "";
  await page.route("**/api/tasks", route => {
    if (route.request().method() !== "POST") return route.continue();
    writes++; id = route.request().postDataJSON().clientRequestId;
    return route.abort("failed");
  });
  await page.route(/\/api\/tasks\/t_[^/]+$/, route => route.fulfill({ json: { task: { ...tasks.find(t => t.taskId === "t-run"), taskId: `t_${id}` } } }));
  await page.goto("/#/new/space/repo-app");
  await page.getByLabel("Prompt", { exact: true }).fill("Reconnect me");
  await page.getByRole("button", { name: "Send now", exact: true }).click();
  await expect.poll(() => id).not.toBe("");
  await expect(page).toHaveURL(new RegExp(`task/t_${id}$`));
  expect(writes).toBe(1);
  expect(await page.evaluate(() => localStorage.getItem("draft:dispatch-prompt:repo-app"))).toBeNull();
});

test("definite rejection offers editing with attachments and settings preserved", async ({ page }) => {
  await page.route("**/api/tasks", route => route.request().method() === "POST"
    ? route.fulfill({ status: 400, json: { error: "Invalid working directory" } }) : route.continue());
  await page.goto("/#/new/space/repo-app");
  await page.getByLabel("Prompt", { exact: true }).fill("Edit after rejection");
  await page.getByLabel("Attach photos", { exact: true }).setInputFiles({ name: "image.png", mimeType: "image/png", buffer: png });
  await page.getByRole("button", { name: "Configure task settings" }).click();
  await page.getByRole("switch", { name: "Isolated worktree" }).click();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await page.getByRole("button", { name: "Send now", exact: true }).click();
  await expect(page.getByText("Not sent", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Edit message", exact: true }).click();
  await expect(page.getByLabel("Prompt", { exact: true })).toHaveValue("Edit after rejection");
  await expect(page.getByAltText("attachment 1", { exact: true })).toBeVisible();
  await expect(page.getByText("Isolated", { exact: true })).toBeVisible();
  await expect(page.getByRole("group", { name: "Your message" })).toHaveCount(0);
});

test("reload preserves an unresolved first message and retries the original ID and attachments", async ({ page }) => {
  const requests: any[] = [];
  await page.route("**/api/tasks", route => {
    if (route.request().method() !== "POST") return route.continue();
    requests.push(route.request().postDataJSON());
    return route.fulfill({ status: 503, json: { error: "Connection interrupted" } });
  });
  await page.goto("/#/new/space/repo-app");
  await page.getByLabel("Prompt", { exact: true }).fill("Survive reload");
  await page.getByLabel("Attach photos", { exact: true }).setInputFiles({ name: "image.png", mimeType: "image/png", buffer: png });
  await page.getByRole("button", { name: "Send now", exact: true }).click();
  await expect(page.getByText("Delivery unconfirmed", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("group", { name: "Your message" })).toContainText("Survive reload");
  await expect(page.getByAltText("Attached image 1", { exact: true })).toBeVisible();
  await expect(composer(page).getByRole("textbox")).toBeDisabled();
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect.poll(() => requests.length).toBe(2);
  expect(requests[1]).toEqual(requests[0]);
});

test("a failed initial history read keeps the accepted first message visible", async ({ page }) => {
  await installScopedStream(page);
  const task = { ...tasks.find(t => t.taskId === "t-run")!, prompt: "Keep the first message", title: undefined };
  await page.route("**/api/tasks", route => route.request().method() === "POST"
    ? route.fulfill({ status: 201, json: { task } }) : route.continue());
  await page.route("**/api/tasks/t-run/history*", route => route.fulfill({ status: 503, json: { error: "History temporarily unavailable" } }));
  await page.goto("/#/new/space/repo-app");
  await page.getByLabel("Prompt", { exact: true }).fill("Keep the first message");
  await page.getByRole("button", { name: "Send now", exact: true }).click();
  await expect(page).toHaveURL(/task\/t-run$/);
  await expect(page.getByRole("alert")).toContainText("History temporarily unavailable");
  await expect(page.getByRole("group", { name: "Your message" })).toHaveCount(1);
  await expect(page.getByRole("group", { name: "Your message" })).toContainText("Keep the first message");
  await expect(page.getByRole("button", { name: "Retry loading conversation", exact: true })).toBeEnabled();
  await expect(composer(page)).toBeInViewport({ ratio: 1 });
});

async function mockPinkyHome(page: Page) {
  const home = { ...tasks[0], taskId: "p_home_example", agent: "codex", origin: "pinky", title: "Pinky", prompt: "", status: "idle" };
  await installScopedStream(page);
  await page.route("**/api/pinky/home", route => route.fulfill({ json: { task: home } }));
  await page.route("**/api/pinky/threads/p_home_example/history?**", route => route.fulfill({ json: { events: [], before: null, cursor: 0 } }));
  return home;
}

test.describe("Pinky with a mouse", () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });

  test("message actions stay reachable and respect a change in project ownership", async ({ page }) => {
    await installInbox(page);
    const home = await mockPinkyHome(page);
    await page.addInitScript(() => localStorage.setItem("pref:pinky", "on"));
    await page.goto("/#/pinky/" + home.taskId);
    await expect.poll(() => page.evaluate(id => (window as unknown as Harness).hasScopedStream(id), home.taskId)).toBe(true);
    await send(page, home.taskId, { type: "tasks", tasks: [home], historyThrough: 0 });
    const project = { ...tasks.find(t => t.taskId === "t-idle-scratch")!,
      prs: tasks.find(t => t.taskId === "t-idle-rich")!.prs!.filter(pr => pr.status === "merged") };
    await sendInbox(page, { type: "tasks", tasks: [project] });
    const text = "The draft covers the rollout, but the rollback steps still need a reviewer.";
    await send(page, home.taskId, { type: "event", event: { taskId: home.taskId, agent: "codex", kind: "assistant_text",
      ts: Date.now(), payload: { text: text + "\n\n[Draft release notes](/#/task/t-idle-scratch)", phase: "final",
        messageId: "pinky-note:insight:example:t-idle-scratch" } } }, 1);
    const menu = page.getByRole("button", { name: "Message actions: " + text });
    await expect(menu).toHaveCSS("opacity", "0");
    await expect(page.getByRole("link", { name: "Draft release notes", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /^(Research this project|Remind me)$/ })).toHaveCount(0);
    await captureForReview(page, "pinky-suggestion-desktop.png");
    const bubble = page.getByText(text, { exact: true });
    await bubble.hover();
    await expect(menu).toHaveCSS("opacity", "1");
    await page.mouse.move(0, 0);
    await expect(menu).toHaveCSS("opacity", "0");
    await bubble.hover();
    await menu.click();
    const actions = page.getByRole("dialog", { name: "Message actions" });
    await expect(actions).toBeVisible();
    await actions.getByRole("button", { name: "Archive task…" }).click();
    const confirm = page.getByRole("alertdialog", { name: /Draft release notes/ });
    const archive = confirm.getByRole("button", { name: "Archive task" });
    await expect(archive).toBeEnabled();
    await sendInbox(page, { type: "tasks", tasks: [{ ...project, updatedAt: project.updatedAt + 1,
      sessionControl: { owner: "shared", connection: "reconnecting", home: "/sessions", transcript: "/sessions/project", cursor: 0, prefixHash: "" } }] });
    await expect(archive).toBeDisabled();
    await confirm.getByRole("button", { name: "Keep" }).click();
    await bubble.hover();
    await menu.click();
    await expect(actions.getByRole("button", { name: "Archive task…" })).toBeDisabled();
  });
});

test("Pinky swipes quote either author on release and leave vertical scrolling native", async ({ page }) => {
  const home = await mockPinkyHome(page);
  const { taskId } = home;
  await page.addInitScript(() => localStorage.setItem("pref:pinky", "on"));
  await page.goto("/#/pinky/" + taskId);
  await expect.poll(() => page.evaluate(id => (window as unknown as Harness).hasScopedStream(id), taskId)).toBe(true);
  await send(page, taskId, { type: "tasks", tasks: [home], historyThrough: 0 });
  const incoming = "The review is ready. Would you like me to check the changes before publishing?";
  const outgoing = "Check the changes";
  await send(page, taskId, { type: "event", event: { taskId, agent: "codex", ts: Date.now(), kind: "assistant_text",
    payload: { text: incoming, phase: "final" } } }, 1);
  await send(page, taskId, { type: "event", event: { taskId, agent: "codex", ts: Date.now(), kind: "status",
    payload: { subtype: "followup", text: outgoing } } }, 2);
  const room = page.getByLabel("Session transcript", { exact: true });
  const field = page.getByLabel("Message", { exact: true });
  const panel = page.getByRole("region", { name: "Replying to message" });
  await field.fill("Keep this draft");
  const touch = await page.context().newCDPSession(page);
  const end = (cancel = false) => touch.send("Input.dispatchTouchEvent", {
    type: cancel ? "touchCancel" : "touchEnd", touchPoints: [],
  });
  async function drag(text: string, steps: number[], dy = 0) {
    const message = room.getByText(text, { exact: true });
    await expect(message).toBeInViewport();
    const box = (await message.boundingBox())!;
    const x = box.x + 20, y = box.y + box.height / 2;
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (const [i, dx] of steps.entries()) {
      await touch.send("Input.dispatchTouchEvent", { type: "touchMove",
        touchPoints: [{ x: x + dx, y: y + dy * (i + 1) / steps.length }] });
    }
    return { message, left: box.x };
  }

  const { message, left } = await drag(incoming, [20, 50, 80, 12]);
  await end();
  await expect.poll(async () => (await message.boundingBox())!.x).toBeCloseTo(left);
  await expect(panel).toHaveCount(0);
  await drag(incoming, [20, 50, 80]);
  await end(true);
  await expect.poll(async () => (await message.boundingBox())!.x).toBeCloseTo(left);
  await expect(panel).toHaveCount(0);

  for (const [text, name] of [[incoming, "incoming"], [outgoing, "outgoing"]] as const) {
    const bubble = await drag(text, [16, 32, 48, 64, 80]);
    await expect.poll(async () => (await bubble.message.boundingBox())!.x).toBeGreaterThan(bubble.left + 10);
    await expect(panel).toHaveCount(0);
    await captureForReview(page, `pinky-swipe-${name}.png`);
    await end();
    await expect(panel).toContainText(text);
    await expect(field).toBeFocused();
    await captureForReview(page, `pinky-quote-${name}.png`);
    await panel.getByRole("button", { name: "Cancel reply" }).click();
    await expect(field).toHaveValue("Keep this draft");
  }

  await send(page, taskId, { type: "event", event: { taskId, agent: "codex", ts: Date.now(), kind: "assistant_text",
    payload: { text: "Review notes. ".repeat(120) + "\n\nSummary", phase: "final" } } }, 3);
  await expect(room.getByText("Summary", { exact: true })).toBeInViewport();
  const before = await room.evaluate(el => el.scrollTop);
  await drag("Summary", [10, 25, 40, 60], 130);
  await end();
  await expect.poll(() => room.evaluate(el => el.scrollTop)).toBeLessThan(before);
  await expect(panel).toHaveCount(0);
  await touch.detach();
});

test("Pinky reveals the held message clear of both docks without moving the conversation", async ({ page }) => {
  const home = await mockPinkyHome(page);
  const { taskId } = home;
  await page.addInitScript(() => localStorage.setItem("pref:pinky", "on"));
  await page.goto("/#/pinky/" + taskId);
  await page.waitForFunction(id => (window as unknown as Harness).hasScopedStream(id), taskId);
  await send(page, taskId, { type: "tasks", tasks: [home], historyThrough: 0 });
  const text = "Please leave the whole message visible while I decide whether to copy it or write a reply.";
  const passage = "Check the release date.";
  const later = ["Later notes. ".repeat(40).trim(), passage, "Next steps. ".repeat(60).trim()].join("\n\n");
  for (const [i, message] of ["Earlier notes. ".repeat(100), text, later].entries()) {
    await send(page, taskId, { type: "event", event: { taskId, agent: "codex", ts: Date.now(), kind: "assistant_text",
      payload: { text: message, phase: "final", messageId: "pinky-note:example-" + i } } }, i + 1);
  }
  const room = page.getByLabel("Session transcript", { exact: true });
  const actions = page.getByRole("dialog", { name: "Message actions" });
  const marker = room.getByText(passage, { exact: true });
  await expect(marker).toBeVisible();
  await room.dispatchEvent("wheel", { deltaY: -100 });
  const touch = await page.context().newCDPSession(page);
  async function hold(message: Locator, edge: string) {
    const { top, bottom, scroll } = await message.evaluate((element, edge) => {
      const view = element.closest("[data-transcript-viewport]")!;
      const { scrollPaddingTop, scrollPaddingBottom } = getComputedStyle(view);
      const top = view.getBoundingClientRect().top + parseFloat(scrollPaddingTop);
      const bottom = view.getBoundingClientRect().bottom - parseFloat(scrollPaddingBottom);
      const box = element.getBoundingClientRect();
      const center = edge === "top" ? top : edge === "bottom" ? bottom : (top + bottom) / 2;
      view.scrollTop += box.y + box.height / 2 - center;
      return { top, bottom, scroll: view.scrollTop };
    }, edge);
    const before = (await message.boundingBox())!;
    const y = (Math.max(before.y, top) + Math.min(before.y + before.height, bottom)) / 2;
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: before.x + 20, y }] });
    await expect(actions).toBeVisible();
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(actions).toBeInViewport({ ratio: 1 });
    return { top, bottom, scroll, before };
  }
  const message = room.getByText(text, { exact: true });
  for (const edge of ["top", "bottom", "middle"]) {
    const { top, bottom, scroll, before } = await hold(message, edge);
    await expect.poll(async () => {
      const box = (await message.boundingBox())!;
      const menu = (await actions.boundingBox())!;
      return box.y >= top && box.y + box.height <= bottom &&
        (box.y + box.height <= menu.y || menu.y + menu.height <= box.y);
    }).toBe(true);
    if (edge === "middle") expect(await message.boundingBox()).toEqual(before);
    expect(await room.evaluate(el => el.scrollTop)).toBe(scroll);
    await page.keyboard.press("Escape");
    await expect(actions).toHaveCount(0);
    await expect.poll(() => message.boundingBox()).toEqual(before);
    expect(await room.evaluate(el => el.scrollTop)).toBe(scroll);
  }

  // Hold a passage far from either end, then pan the answer under the open menu.
  const { top, scroll, before } = await hold(marker, "bottom");
  const copy = actions.getByRole("button", { name: "Copy", exact: true });
  await copy.tap({ trial: true });
  await expect(marker).toBeInViewport({ ratio: 1 });
  const menu = (await actions.boundingBox())!;
  const held = (await marker.boundingBox())!;
  expect(held.y).toBeGreaterThanOrEqual(top);
  expect(held.y + held.height).toBeLessThan(menu.y);
  // A tap during a native fling can stop the scroll without activating Copy.
  const pan = await room.locator("[data-pinky-scroll]").evaluateHandle(el => ({
    finished: new Promise<void>(resolve => el.addEventListener("scrollend", () => resolve(), { once: true })),
  }));
  const x = held.x + 20, y = (top + menu.y) / 2;
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (const dy of [30, 60, 90]) {
    await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - dy }] });
  }
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await pan.evaluate(({ finished }) => finished);
  expect((await marker.boundingBox())!.y).toBeLessThan(held.y - held.height);
  expect(await actions.boundingBox()).toEqual(menu);
  expect(await room.evaluate(el => el.scrollTop)).toBe(scroll);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await copy.tap();
  await expect(actions).toHaveCount(0);
  await expect.poll(() => marker.boundingBox()).toEqual(before);
  expect(await room.evaluate(el => el.scrollTop)).toBe(scroll);
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(later);
  await touch.detach();
});

test("Pinky keeps room and reply drafts across task navigation", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.emulateMedia({ colorScheme: "light" });
  const sentAt = new Date().setHours(9, 0, 0, 0);
  const home = await mockPinkyHome(page);
  await page.goto("/#/pinky");
  await expect(page.getByRole("searchbox", { name: "Search sessions" })).toBeVisible();
  await page.goto("/#/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const pinky = page.getByRole("switch", { name: "Pinky", exact: true });
  let enabled = false;
  await page.route("**/api/pinky/preference", async route => {
    if (route.request().method() === "PUT") enabled = route.request().postDataJSON().type === "enable";
    await route.fulfill({ json: { enabled } });
  });
  await pinky.click();
  await expect(pinky).toBeChecked();
  expect(enabled).toBe(true);
  await pinky.click();
  await expect(pinky).not.toBeChecked();
  expect(enabled).toBe(false);
  await pinky.click();
  await expect(pinky).toBeChecked();
  await page.getByRole("button", { name: "Close settings" }).click();
  await page.goto("/#/new/space/repo-app");
  await page.getByLabel("Prompt", { exact: true }).fill("Keep this ordinary draft");
  await page.getByRole("button", { name: "Pinky", exact: true }).click();
  await expect(page).toHaveURL(/#\/pinky\/p_home_example$/);
  await expect.poll(() => page.evaluate(() => (window as unknown as { hasScopedStream(id: string): boolean }).hasScopedStream("p_home_example"))).toBe(true);
  await send(page, home.taskId, { type: "tasks", tasks: [home], historyThrough: 0 });
  await send(page, home.taskId, { type: "event", event: { taskId: home.taskId, agent: "codex", ts: sentAt + 0, kind: "assistant_text",
    payload: { text: "What would you like to pick up today?", phase: "final", messageId: "pinky-note:welcome" } } }, 1);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(composer(page)).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("combobox", { name: "Space", exact: true })).toHaveCount(0);
  await expect(page.getByText("What would you like to pick up today?", { exact: true })).toBeVisible();
  await send(page, home.taskId, { type: "event", event: { taskId: home.taskId, agent: "codex", ts: sentAt + 1000, kind: "assistant_text",
    payload: { text: "“Draft release notes” has been quiet for a week. Would you like to pick it up again?\n\n[Open task](/#/task/t-idle-scratch)", phase: "final", messageId: "pinky-note:quiet:t-idle-scratch" } } }, 2);
  await expect(page.getByText(/has been quiet for a week/)).toBeVisible();
  await captureForReview(page, "pinky-main-chat.png");
  const field = page.getByLabel("Message", { exact: true });
  await expect(page.getByRole("button", { name: /^(Research an idea|Research this project|Remind me)$/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Configure task settings" })).toHaveCount(0);
  const draft = "Find one small experiment for the next release.";
  await field.fill(draft);
  const replyPanel = page.getByRole("region", { name: "Replying to message" });
  await expect(replyPanel).toHaveCount(0);

  const bubble = page.getByText(/has been quiet for a week/);
  const menu = page.getByRole("button", { name: /^Message actions: “Draft release notes/ });
  await expect(menu).toHaveCSS("opacity", "0");
  await expect(menu).toHaveCSS("pointer-events", "none");
  await bubble.tap();
  const actions = page.getByRole("dialog", { name: "Message actions" });
  await expect(actions).toHaveCount(0);
  await expect(replyPanel).toHaveCount(0);
  // Hold through menu opening, then release before making an explicit choice.
  const point = { pointerType: "touch", pointerId: 7, button: 0, isPrimary: true, clientX: 80, clientY: 120 };
  await bubble.dispatchEvent("pointerdown", point);
  await expect(actions).toBeVisible();
  await bubble.dispatchEvent("pointerup", point);
  await expect(replyPanel).toHaveCount(0);
  await expect(actions).toBeInViewport({ ratio: 1 });
  await captureForReview(page, "pinky-message-actions.png");
  await actions.getByRole("button", { name: "Remind me" }).tap();
  const reminder = page.getByRole("dialog", { name: "Message reminder" });
  await expect(reminder).toContainText("Draft release notes");
  await page.keyboard.press("Escape");
  await expect(reminder).toHaveCount(0);
  await expect(field).toHaveValue(draft);
  await expect(menu).toBeFocused();
  await page.keyboard.press("Enter");
  await actions.getByRole("button", { name: "Reply", exact: true }).tap();
  await expect(replyPanel).toContainText("Draft release notes");
  await expect(field).toBeFocused();
  await expect(field).toBeEmpty();
  await field.fill("What is left to review?");
  await page.getByRole("button", { name: "Cancel reply" }).click();
  await expect(field).toHaveValue(draft);
  await field.press("Shift+Tab");
  await expect(menu).toBeFocused();
  await expect(menu).toHaveCSS("opacity", "1");
  await page.keyboard.press("Enter");
  await expect(actions.getByRole("button", { name: "Reply", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(field).toHaveValue("What is left to review?");
  await captureForReview(page, "pinky-reply-composer.png");
  const sent: { text: string; replyToKey?: number }[] = [];
  await page.route("**/api/pinky/threads/p_home_example/messages", async route => {
    sent.push(route.request().postDataJSON());
    if (sent.length === 1) return route.fulfill({ status: 409, json: { error: "Try sending again" } });
    await route.fulfill({ json: { runId: null, paused: false, revision: sent.length, messages: [] } });
  });
  const sendReply = page.getByRole("button", { name: "Send reply" });
  await sendReply.click();
  await expect.poll(() => sent.length).toBe(1);
  await expect(field).toHaveValue("What is left to review?");
  await expect(replyPanel).toContainText("Draft release notes");
  await sendReply.click();
  await expect(replyPanel).toHaveCount(0);
  await expect(field).toHaveValue(draft);
  expect(sent[1]).toMatchObject({ text: "What is left to review?", replyToKey: 2 });
  await send(page, home.taskId, { type: "event", event: { taskId: home.taskId, agent: "codex", ts: sentAt + 3600000, kind: "status",
    payload: { subtype: "followup", text: "What is left to review?", replyTo: { key: 2, role: "assistant", text: "“Draft release notes” has been quiet for a week." } } } }, 3);
  await send(page, home.taskId, { type: "event", event: { taskId: home.taskId, agent: "codex", ts: sentAt + 3601000, kind: "assistant_text",
    payload: { text: "The release notes are ready for your review.", phase: "final", replyTo: { key: 3, role: "user", text: "What is left to review?" } } } }, 4);
  const history = page.getByRole("dialog", { name: "Reply history" });
  const replies = page.getByRole("button", { name: "2 replies", exact: true });
  await replies.click();
  await expect(history).toContainText("The release notes are ready for your review.");
  await expect(history).not.toContainText("What would you like to pick up today?");
  await expect(history.getByRole("textbox")).toHaveCount(0);
  await captureForReview(page, "pinky-reply-thread-mobile.png");
  await page.keyboard.press("Escape");
  await expect(history).toHaveCount(0);
  await expect(replies).toBeFocused();
  await page.setViewportSize({ width: 1360, height: 860 });
  await captureForReview(page, "pinky-room-reply-count.png");
  await page.getByRole("button", { name: /^Open quoted message: What is left/ }).click();
  await expect(history).toContainText("What is left to review?");
  await expect(history).toContainText("The release notes are ready for your review.");
  await captureForReview(page, "pinky-reply-thread-desktop.png");
  await history.getByRole("link", { name: "Open task", exact: true }).click();
  await expect(page).toHaveURL(/#\/task\/t-idle-scratch$/);
  expect(page.context().pages()).toHaveLength(1);
  await page.goBack();
  await expect(page).toHaveURL(/#\/pinky\/p_home_example$/);
  await expect(history).toHaveCount(0);
  await expect(replyPanel).toHaveCount(0);
  await expect(field).toHaveValue(draft);
  await page.getByRole("button", { name: "Send now", exact: true }).click();
  await expect.poll(() => sent.length).toBe(3);
  expect(sent[2].text).toBe(draft);
  expect(sent[2]).not.toHaveProperty("replyToKey");
  await page.goto("/#/new/space/repo-app");
  await expect(page.getByLabel("Prompt", { exact: true })).toHaveValue("Keep this ordinary draft");
});

test("Pinky answers in the chat bubble and keeps the main draft across worker requests", async ({page}) => {
  await page.addInitScript(() => localStorage.setItem("pref:pinky", "on"));
  const home = await mockPinkyHome(page);
  const actions: unknown[] = [];
  await page.route("**/api/pinky/results/p_home_example/*", route => route.fulfill({ json: {
    report: route.request().url().endsWith("/previous") ? "Source confirmed. " + "Background. ".repeat(180) + "Keep the backup." : null,
  } }));
  const options = ["Use the first draft", "Combine both drafts", "Start over"];
  const prompts = [
    {id: "draft:1", kind: "question", questions: [{ question: "Which draft?", options: options.map(label => ({label})) }]},
    {id: "draft:2", kind: "question", questions: [{ question: "Which headline?", options: [] }]},
    {id: "draft:3", kind: "permission", tool: "Edit", details: JSON.stringify({path: "draft.md"})},
  ];
  await page.route("**/api/pinky/activity/p_home_example", async route => {
    if (route.request().method() === "POST") actions.push(route.request().postDataJSON());
    await route.fulfill({ json: { review: false, jobs: [{ id: "draft", state: "running", request: "Review drafts",
      deliveries: [{ kind: "guide", state: "failed", reason: "rejected", attempts: 3 }],
      prompts: prompts.slice(actions.length, actions.length + 1) },
      { id: "previous", state: "done", outcome: "completed", prompts: [], request: "Check source", summary: "Source confirmed", hasResult: true }] } });
  });
  await page.goto("/#/pinky");
  await expect.poll(() => page.evaluate(() => (window as unknown as { hasScopedStream(id: string): boolean }).hasScopedStream("p_home_example"))).toBe(true);
  await send(page, home.taskId, {type: "tasks", tasks: [home], historyThrough: 0});
  const composer = page.getByLabel("Message", {exact: true});
  await composer.fill("Separate draft");
  const ask = (seq: number, id: string, text: string) => send(page, home.taskId, {type: "event", event: {
    taskId: home.taskId, agent: "codex", ts: Date.now(), kind: "assistant_text",
    payload: {text, phase: "final", messageId: "pinky-note:decision:" + id}}}, seq);
  await ask(1, "draft:1", "Which draft?");
  const choice = page.getByRole("button", {name: options[1]});
  await expect(choice).toBeVisible();
  await captureForReview(page, "pinky-decision.png");
  await choice.click();
  await expect.poll(() => actions).toMatchObject([{type: "answer", id: "draft:1", answers: [{selected: [options[1]]}]}]);
  await send(page, home.taskId, {type: "event", event: {taskId: home.taskId, agent: "codex", ts: Date.now(), kind: "status",
    payload: {subtype: "followup", messageId: "pinky-response:draft:1", text: options[1], authoredText: true,
      pinkyChoice: {kind: "question", options, selected: [options[1]]}}}}, 2);
  await expect(choice).toHaveAttribute("aria-pressed", "true");
  await expect(choice).toBeDisabled();
  await expect(page.getByText(options[1], {exact: true})).toHaveCount(1);
  await expect(composer).toHaveValue("Separate draft");
  await ask(3, "draft:2", "Which headline?");
  await page.getByRole("button", {name: "Write a reply", exact: true}).click();
  await composer.fill("The second one");
  await page.getByRole("button", {name: "Send reply"}).click();
  await expect(composer).toHaveValue("Separate draft");
  expect(actions[1]).toMatchObject({type: "answer", id: "draft:2", answers: [{notes: "The second one"}]});
  await ask(4, "draft:3", "May I edit the file?");
  await expect(page.getByText("draft.md", {exact: true})).toBeVisible();
  await page.getByRole("button", {name: "Deny", exact: true}).click();
  await expect.poll(() => actions[2]).toEqual({type: "permission", id: "draft:3", allow: false});

  // A clarification from Brain must create a targeted chat reply, never a worker command.
  const answerId = crypto.randomUUID();
  const labels = ["Prepare a summary", "Wait for edits"];
  const replies: unknown[] = [];
  await page.route("**/api/pinky/threads/p_home_example/messages", async route => {
    replies.push(route.request().postDataJSON());
    await route.fulfill({ json: { runId: null, paused: false, revision: 1, messages: [] } });
  });
  await send(page, home.taskId, {type: "event", event: {taskId: home.taskId, agent: "codex", ts: Date.now(), kind: "assistant_text",
    payload: {text: "What should I do next?", phase: "final", messageId: "brain:summary", pinkyOptions: {answerId, labels}}}}, 5);
  const suggestion = page.getByRole("button", {name: labels[0]});
  await suggestion.press("Enter");
  await expect.poll(() => replies).toMatchObject([{clientMessageId: answerId, replyToKey: 5, text: labels[0]}]);
  await send(page, home.taskId, {type: "event", event: {taskId: home.taskId, agent: "codex", ts: Date.now(), kind: "status",
    payload: {subtype: "followup", messageId: answerId, text: labels[0], authoredText: true,
      replyTo: {key: 5, role: "assistant", text: "What should I do next?"}}}}, 6);
  await expect(suggestion).toHaveAttribute("aria-pressed", "true");
  await expect(composer).toHaveValue("Separate draft");
  expect(actions).toHaveLength(3);
  const panel = page.getByRole("dialog", {name: "Activity"});
  await expect(panel).toHaveCount(0);
  await page.getByRole("button", {name: /Pinky · Activity/}).click();
  await expect(panel).toContainText("Working");
  await expect(panel).toContainText("Guidance · Delivery failed · Runner rejected the command · 3 attempts");
  await expect(panel.getByRole("switch")).toHaveCount(0);
  const stop = panel.getByRole("button", { name: "Stop work" });
  await expect(stop).toBeVisible();
  await captureForReview(page, "pinky-activity.png");
  const guide = panel.getByRole("textbox", { name: "Guide work" });
  await guide.fill("Keep the short headline");
  await panel.getByRole("button", { name: /Check source/ }).press("Enter");
  await expect(panel.getByText("Source confirmed")).toBeVisible();
  await panel.getByRole("button", { name: "View original report" }).click();
  await expect(page.getByRole("dialog", { name: "Original report" })).toContainText("Keep the backup.");
  await page.keyboard.press("Escape");
  await expect(guide).toHaveValue("Keep the short headline");
  await stop.click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click();
  await expect(stop).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await page.getByRole("button", { name: /Pinky · Activity/ }).click();
  await expect(guide).toHaveValue("Keep the short headline");
  expect(actions).toHaveLength(3);
  await panel.getByRole("button", { name: "Send guidance" }).click();
  await expect(guide).toHaveValue("");
  expect(actions[3]).toMatchObject({ type: "guide", id: "draft", text: "Keep the short headline" });
  await page.keyboard.press("Escape");
  await send(page, home.taskId, {type: "event", event: {taskId: home.taskId, agent: "codex", ts: Date.now(), kind: "assistant_text",
    payload: {text: "Headline updated.", phase: "final", messageId: "pinky-note:worker:draft",
      pinkyReport: "Kept the short headline. Reviewed both drafts."}}}, 7);
  const original = page.getByRole("button", {name: "View original report"});
  await expect(page.getByText(/Reviewed both drafts/)).toHaveCount(0);
  await original.press("Enter");
  await expect(page.getByRole("dialog", {name: "Original report"})).toContainText("Reviewed both drafts.");
  await page.keyboard.press("Escape");
  await expect(original).toBeFocused();
  await expect(composer).toHaveValue("Separate draft");
});

test("Pinky can answer a second worker and send a message while the first answer is pending", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("pref:pinky", "on"));
  const home = await mockPinkyHome(page);
  const jobs = ["Review drafts", "Check layout"].map((request, index) => ({
    id: String(index), request, state: "running", operation: index ? "github" : "search", prompts: [{
      id: "ask-" + index, kind: "question", questions: [{ question: request + "?", options: [{ label: request }] }],
    }],
  }));
  let finish!: () => void;
  const held = new Promise<void>(resolve => { finish = resolve; });
  const answers: string[] = [];
  const messages: string[] = [];
  await page.route("**/api/pinky/activity/p_home_example", async route => {
    if (route.request().method() === "POST") {
      const { id } = route.request().postDataJSON();
      answers.push(id);
      if (id === "ask-0") await held;
      jobs.find(job => job.prompts[0]?.id === id)!.prompts = [];
    }
    await route.fulfill({ json: { review: false, jobs } });
  });
  await page.route("**/api/pinky/threads/p_home_example/messages", async route => {
    messages.push(route.request().postDataJSON().text);
    await route.fulfill({ json: { runId: null, paused: false, revision: 1, messages: [] } });
  });
  await page.goto("/#/pinky");
  await expect.poll(() => page.evaluate(id => (window as unknown as Harness).hasScopedStream(id), home.taskId)).toBe(true);
  await send(page, home.taskId, { type: "tasks", tasks: [home], historyThrough: 0 });
  const editor = page.getByLabel("Message", { exact: true });
  await editor.fill("Plan tomorrow");
  for (const [i, job] of jobs.entries()) {
    await send(page, home.taskId, { type: "event", event: {
      taskId: home.taskId, agent: "codex", ts: Date.now(), kind: "assistant_text",
      payload: { text: job.request + "?", phase: "final", messageId: "pinky-note:decision:ask-" + i },
    } }, i + 1);
  }
  const working = page.getByRole("status", { name: "Pinky is working" });
  const choices = jobs.map(job => page.getByRole("button", { name: job.request, exact: true }));
  try {
    await expect(editor).toBeFocused();
    await expect(choices[0]).toBeVisible();
    await expect(working).toHaveCount(0);
    await choices[0].click();
    await expect.poll(() => answers).toEqual(["ask-0"]);
    await expect(choices[0]).toBeDisabled();
    await choices[1].press("Enter");
    await expect.poll(() => answers).toEqual(["ask-0", "ask-1"]);
    await expect(choices[1]).toHaveCount(0);
    await expect(working).toHaveText("Checking GitHub");
    // The final message can precede a refreshed snapshot of running jobs.
    await send(page, home.taskId, { type: "event", event: {
      taskId: home.taskId, agent: "codex", ts: Date.now(), kind: "assistant_text",
      payload: { text: "Layout checked.", phase: "final", messageId: "pinky-note:worker:1" },
    } }, 3);
    await expect(working).toHaveCount(0);
    await expect(choices[0]).toBeDisabled();
    await expect(editor).toHaveValue("Plan tomorrow");
    await editor.press("Control+Enter");
    await expect.poll(() => messages).toEqual(["Plan tomorrow"]);
  } finally {
    finish();
  }
  await expect(choices[0]).toHaveCount(0);
});

test("Pinky memory controls keep the main draft and require confirmation before deletion", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.addInitScript(() => localStorage.setItem("pref:pinky", "on"));
  const home = await mockPinkyHome(page);
  const notes = [{ id: 1, source: "chat", kind: "preference", topic: "Release notes", space: "Planner",
    text: "Keep release notes short and include a link to the full changes.", updatedAt: Date.now() }];
  const migrations: unknown[] = [];
  await page.route("**/api/pinky/preference", async route => {
    if (route.request().method() === "PUT") migrations.push(route.request().postDataJSON());
    await route.fulfill({ json: { enabled: migrations.length ? true : null } });
  });
  await page.route("**/api/pinky/memory", async route => {
    if (route.request().method() === "POST") {
      const input = route.request().postDataJSON();
      if (input.type === "forget" && input.id === 1) notes.pop();
    }
    await route.fulfill({ json: { enabled: true, notes } });
  });
  await page.goto("/#/pinky/" + home.taskId);
  await expect.poll(() => page.evaluate(() => (window as unknown as Harness).hasScopedStream("p_home_example"))).toBe(true);
  await send(page, home.taskId, { type: "tasks", tasks: [home], historyThrough: 0 });
  const editor = page.getByLabel("Message", { exact: true });
  await editor.fill("Keep this draft");
  const menu = page.getByRole("button", { name: "Pinky menu" });
  await menu.click();
  await expect(page.getByRole("menuitem")).toHaveText(["Search messages", "Reminders", "Memory", /Agent & account.*Codex/]);
  await captureForReview(page, "pinky-menu.png");
  await page.getByRole("menuitem", { name: /Agent & account/ }).click();
  const settings = page.getByRole("dialog", { name: "Agent & account" });
  await expect(settings.getByRole("button", { name: /^Account/ })).toBeVisible();
  await expect(settings.getByRole("switch")).toHaveCount(0);
  await expect(settings.getByRole("combobox")).toHaveCount(0);
  expect(migrations).toMatchObject([{ type: "enable", migrate: true, brain: "chat" }]);
  await captureForReview(page, "pinky-account.png");
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  await menu.click();
  await page.getByRole("menuitem", { name: "Memory" }).click();
  const sheet = page.getByRole("dialog", { name: "Memory" });
  await expect(sheet.getByRole("switch")).toHaveCount(0);
  await captureForReview(page, "pinky-memory.png");
  await sheet.getByRole("button", { name: "Forget Release notes" }).click();
  expect(notes).toHaveLength(1);
  await sheet.getByRole("button", { name: "Delete" }).click();
  await expect(sheet.getByText("No saved memories yet.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  await expect(editor).toHaveValue("Keep this draft");
});

test("Pinky keeps one chat and its draft across account changes, search and old new-chat links", async ({ page }) => {
  await page.setViewportSize({ width: 1360, height: 860 });
  await page.addInitScript(() => localStorage.setItem("pref:pinky", "on"));
  const home = await mockPinkyHome(page);
  let review = false;
  await page.route("**/api/pinky/activity/p_home_example", async route => {
    if (route.request().method() === "POST") {
      expect(route.request().postDataJSON()).toEqual({ type: "policy", review: true });
      review = true;
    }
    await route.fulfill({ json: { review, jobs: [] } });
  });
  await page.goto("/#/new/space/repo-app");
  await page.getByLabel("Prompt", { exact: true }).fill("Keep this ordinary draft");
  await page.getByRole("button", { name: "Pinky", exact: true }).click();
  await expect(page).toHaveURL(/#\/pinky\/p_home_example$/);
  await expect.poll(() => page.evaluate(() => (window as unknown as { hasScopedStream(id: string): boolean }).hasScopedStream("p_home_example"))).toBe(true);
  await send(page, home.taskId, { type: "tasks", tasks: [home], historyThrough: 0 });
  await page.getByLabel("Message", { exact: true }).fill("Keep the room draft");
  await page.route("**/api/pinky/threads/p_home_example/pinky-account", async route => {
    expect(route.request().postDataJSON()).toEqual({ agent: "claude", accountId: "local-claude", previousAccountId: "local-codex" });
    await route.fulfill({ json: { task: { ...home, agent: "claude" } } });
  });
  const roomMenu = page.getByRole("button", { name: "Pinky menu" });
  const settings = page.getByRole("dialog", { name: "Agent & account" });
  async function openAccount() {
    await roomMenu.click();
    await page.getByRole("menuitem", { name: /Agent & account/ }).click();
    await settings.getByRole("button", { name: /^Account/ }).click();
  }
  await openAccount();
  const brain = settings.getByRole("combobox", { name: "Chat account" });
  await expect(brain).toHaveText("Same as coding");
  await brain.click();
  await expect(page.getByRole("option", { name: "Off", exact: true })).toHaveCount(0);
  await page.getByRole("option", { name: "Codex · Local" }).click();
  await expect(brain).toHaveText("Codex · Local");
  await settings.getByRole("button", { name: /^Model/ }).click();
  await expect(settings.getByRole("combobox", { name: "Model" })).toBeVisible();
  await expect(settings.getByRole("combobox", { name: "Effort" })).toBeVisible();
  await settings.getByRole("button", { name: /^Permissions/ }).click();
  await expect(settings.getByRole("combobox", { name: "Permission" })).toBeVisible();
  const approval = settings.getByRole("switch", { name: "Ask before starting new work" });
  await approval.click();
  await expect(approval).toBeChecked();
  await captureForReview(page, "pinky-permissions.png");
  await page.keyboard.press("Escape");
  await expect(roomMenu).toBeFocused();
  await expect(page.getByLabel("Message", { exact: true })).toHaveValue("Keep the room draft");
  await openAccount();
  await page.getByRole("button", { name: /^Choose account, Codex/ }).click();
  await page.getByRole("radio", { name: "Claude", exact: true }).click();
  await page.getByRole("button", { name: "Switch for this chat" }).click();
  await expect(page.getByText(/Switched to Claude/)).toBeVisible();
  await expect(page).toHaveURL(/#\/pinky\/p_home_example$/);
  await expect(page.getByLabel("Message", { exact: true })).toHaveValue("Keep the room draft");
  await roomMenu.click();
  await expect(page.getByRole("menuitem", { name: "Conversation history" })).toHaveCount(0);
  await expect(page.getByText("Main chat", { exact: true })).toHaveCount(0);
  await page.getByRole("menuitem", { name: /Agent & account/ }).click();
  await settings.getByRole("button", { name: /^Account/ }).click();
  await expect(brain).toHaveText("Codex · Local");
  await page.keyboard.press("Escape");
  const activity = page.getByRole("button", { name: /Pinky · Activity/ });
  await activity.click();
  await page.getByRole("button", { name: "Diagnostics" }).click();
  await page.getByRole("button", { name: "Session details" }).click();
  const details = page.getByRole("dialog", { name: "Session details" });
  await expect(details.getByRole("button", { name: "Close" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(activity).toBeFocused();
  await roomMenu.click();
  let failed = false;
  await page.route("**/api/pinky/search", async route => {
    expect(route.request().postDataJSON()).toEqual({ query: "launch" });
    if (!failed) {
      failed = true;
      return route.fulfill({ status: 503, json: { error: "Unavailable" } });
    }
    await route.fulfill({ json: { messages: [{ room: home.taskId, key: 1, role: "assistant",
      text: "The launch checklist is ready.", ts: Date.now() }] } });
  });
  await page.getByRole("menuitem", { name: "Search messages" }).click();
  const search = page.getByRole("dialog", { name: "Search messages" });
  await search.getByRole("searchbox").fill("launch");
  await expect(search.getByRole("alert")).toContainText("Couldn’t search messages.");
  await search.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(search.getByText("The launch checklist is ready.")).toBeVisible();
  await search.getByRole("button", { name: "Reply", exact: true }).click();
  await expect(page.getByRole("button", { name: "Cancel reply" })).toBeVisible();
  await expect(page.getByLabel("Message", { exact: true })).toBeFocused();
  await page.getByRole("button", { name: "Cancel reply" }).click();
  await expect(page.getByRole("button", { name: "Cancel reply" })).toHaveCount(0);
  await expect(page.getByLabel("Message", { exact: true })).toHaveValue("Keep the room draft");
  await page.goto("/#/new/space/repo-app");
  await expect(page.getByLabel("Prompt", { exact: true })).toHaveValue("Keep this ordinary draft");
  await page.goto("/#/pinky/new");
  await expect(page).toHaveURL(/#\/pinky\/p_home_example$/);
  await expect(page.getByLabel("Message", { exact: true })).toHaveValue("Keep the room draft");
});

test("Pinky keeps sent bubbles in place while delivery enables message actions", async ({ page }) => {
  const ts = new Date().setHours(12, 0, 0, 0);
  await page.clock.setFixedTime(ts);
  const home = await mockPinkyHome(page);
  const { taskId } = home;
  await page.addInitScript(() => localStorage.setItem("pref:pinky", "on"));
  await page.goto("/#/pinky/" + taskId);
  await page.waitForFunction(id => (window as unknown as Harness).hasScopedStream(id), taskId);
  await send(page, taskId, { type: "tasks", tasks: [home], historyThrough: 0 });
  const editor = page.getByLabel("Message", { exact: true });
  const bubbles = page.getByRole("group", { name: "Your message" }).locator('[data-slot="bubble"]');
  const boxes = () => bubbles.evaluateAll(nodes => nodes.map(node => {
    const { x, y, width, height } = node.getBoundingClientRect();
    return { x, y, width, height };
  }));
  let seq = 0;
  for (const text of ["Hi", "Keep the layout steady while this longer message wraps across lines.\nCheck again."]) {
    const url = "**/api/pinky/threads/p_home_example/messages";
    const held = Promise.withResolvers<void>();
    await page.route(url, async route => {
      await held.promise;
      await route.fulfill({ json: { runId: null, paused: false, revision: seq, messages: [] } });
    }, { times: 1 });
    await editor.fill(text);
    const before = await boxes();
    const [request] = await Promise.all([page.waitForRequest(url), editor.press("Control+Enter")]);
    const { clientMessageId } = request.postDataJSON();
    await expect(bubbles.last()).toHaveText(text);
    const pending = await boxes();
    await send(page, taskId, { type: "event", event: { taskId, agent: "codex", kind: "status", ts,
      payload: { subtype: "followup", text, messageId: clientMessageId } } }, ++seq);
    await expect(page.locator('[data-message-key="' + seq + '"]')).toContainText(text);
    const received = await boxes();
    held.resolve();
    await expect(page.getByRole("button", { name: /^Message actions:/ })).toHaveCount(seq);

    expect(pending.slice(0, -1)).toEqual(before);
    expect(received).toEqual(pending);
    expect(await boxes()).toEqual(pending);
  }
});

test("Pinky replaces tool activity with the final chat message, including on reopen", async ({ page }) => {
  const taskId = "p_home_example";
  const task = { ...tasks[0], taskId, origin: "pinky", agent: "codex", prompt: "", title: "Pinky", status: "idle" };
  const ts = new Date().setHours(16, 27, 0, 0);
  const prompt = "Did the release notes get published?";
  const answer = "The [release notes](/#/task/t-idle-scratch) are published. The download link is ready to share.";
  const user = { taskId, agent: "codex", kind: "status", ts, payload: { subtype: "followup", text: prompt } };
  // Earlier servers attached a quote to every answer, even without a reply selection.
  const final = { text: answer, phase: "final", replyTo: { key: 1, text: prompt, role: "user" } };
  await installScopedStream(page);
  await page.addInitScript(() => localStorage.setItem("pref:pinky", "on"));
  const history = "**/api/pinky/threads/p_home_example/history?**";
  await page.route(history, route => route.fulfill({ json: { events: [], before: null, cursor: 0 } }));
  await page.goto("/#/pinky/" + taskId);
  await expect.poll(() => page.evaluate(id => (window as unknown as { hasScopedStream(id: string): boolean }).hasScopedStream(id), taskId)).toBe(true);
  await send(page, taskId, { type: "tasks", tasks: [{ ...task, status: "running" }], historyThrough: 0 });
  await send(page, taskId, { type: "event", event: user }, 1);
  await send(page, taskId, { type: "event", event: { taskId, agent: "codex", kind: "tool_call", ts, payload: { id: "read", name: "read_file" } } }, 2);
  const working = page.getByRole("status", { name: "Pinky is working" });
  await expect(working).toBeVisible();
  await expect(working).toHaveText("Reading files");
  const room = page.getByRole("region", { name: "Session transcript" });
  await expect(room.locator('[data-slot="trace"]')).toHaveCount(0);
  await send(page, taskId, { type: "event", event: { taskId, agent: "codex", kind: "assistant_text", ts, payload: final } }, 3);
  const link = room.getByRole("link", { name: "release notes" });
  await expect(link).toBeVisible();
  await expect(working).toHaveCount(0);
  await expect(room.locator('[data-slot="trace"]')).toHaveCount(0);

  // The durable display page omits the raw tool events and carries an activity summary.
  await page.route(history, route => route.fulfill({ json: { events: [], before: null, cursor: 3, activity: "ended", transcript: [
    { type: "message", key: 1, endSeq: 1, revision: 1, item: { key: 1, kind: "status", event: user } },
    { type: "activity", key: 2, endSeq: 2, revision: 2, live: false, items: [], details: true, summary: { label: "Activity · 1 tool", count: 1 } },
    { type: "message", key: 3, endSeq: 3, revision: 3, item: { key: 3, kind: "assistant_text", ts, agent: "codex", ...final } },
  ] } }));
  await page.reload();
  await expect(link).toBeVisible();
  await expect(room.getByRole("button", { name: "1 reply", exact: true })).toHaveCount(0);
  await expect(room.getByRole("button", { name: /^Open quoted message/ })).toHaveCount(0);
  await expect(room.locator('[data-slot="trace"]')).toHaveCount(0);
  await expect(working).toHaveCount(0);
  await send(page, taskId, { type: "tasks", tasks: [task], historyThrough: 3 });
  await captureForReview(page, "pinky-finished-chat-mobile.png");
});

test("a legacy Pinky opening shows the greeting and preserves the same text in a later message", async ({ page }) => {
  const taskId = "t_legacy";
  const text = 'Hello\n\nRecent tasks in the selected Space (reference data):\n[{"title":"Draft","status":"Done","task":"/#/task/t_example"}]';
  await page.addInitScript(() => localStorage.setItem("pref:pinky", "on"));
  await installScopedStream(page);
  const task = { ...tasks[0], taskId, origin: "pinky", prompt: text };
  await page.goto("/#/pinky/" + taskId);
  await expect.poll(() => page.evaluate(id => (window as unknown as { hasScopedStream(id: string): boolean }).hasScopedStream(id), taskId)).toBe(true);
  await send(page, taskId, { type: "tasks", tasks: [task], historyThrough: 0 });
  for (const [index, subtype] of ["dispatch", "followup"].entries()) {
    await send(page, taskId, { type: "event", event: { taskId, agent: "codex", ts: index + 1, kind: "status", payload: { subtype, text } } }, index + 1);
  }
  const bubbles = page.getByRole("group", { name: "Your message", exact: true });
  await expect(bubbles.first()).toHaveText("Hello");
  await expect(bubbles.nth(1)).toContainText("/#/task/t_example");
});
