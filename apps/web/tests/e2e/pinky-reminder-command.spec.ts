import { expect, test } from "@playwright/test";
import { tasks } from "../fixtures.mjs";
import { installScopedStream, send, type Harness } from "./_session-stream";

test.use({ serviceWorkers: "block", timezoneId: "Asia/Seoul" });

test("Pinky sends natural reminders to Brain after upgrading an old room and keeps explicit commands local", async ({ page }) => {
  const taskId = "p_home_command";
  const home = { ...tasks[0], taskId, agent: "claude", origin: "pinky", title: "Pinky", status: "idle", prompt: "" };
  const requests: { at: number; topic: string; locale: string; timeZone: string }[] = [];
  const providerMessages: { text: string; pinkyDevice: { timeZone: string } }[] = [];
  await installScopedStream(page);
  await page.addInitScript(() => {
    localStorage.setItem("pref:pinky", "on");
    localStorage.setItem("pref:pinky-brain", "off");
  });
  await page.route("**/api/pinky/threads", route => route.fulfill({ json: { tasks: [home] } }));
  await page.route("**/api/pinky/threads/*/history?**", route => route.fulfill({ json: { events: [], cursor: 0, before: null } }));
  await page.route("**/api/pinky/threads/*/messages", route => {
    providerMessages.push(route.request().postDataJSON());
    return route.fulfill({ json: { runId: null, revision: 1, paused: false, messages: [] } });
  });
  await page.route("**/api/pinky/threads/*/pinky-reminder-command", route => {
    requests.push(route.request().postDataJSON());
    return route.fulfill({ json: { task: home } });
  });
  const now = new Date("2027-01-15T15:30:00+09:00");
  await page.clock.setFixedTime(now);
  await page.goto("/#/pinky/" + taskId);
  await expect.poll(() => page.evaluate(id => (window as unknown as Harness).hasScopedStream(id), taskId)).toBe(true);
  await send(page, taskId, { type: "tasks", tasks: [home], historyThrough: 0 });
  const field = page.getByLabel("Message", { exact: true });
  const submit = page.getByRole("button", { name: "Send now", exact: true });
  await field.fill("/리마인드 내일 25:00 초안 확인");
  await submit.click();
  await expect(page.getByText(/Try \/remind 30m/)).toBeVisible();
  await expect(field).toHaveValue("/리마인드 내일 25:00 초안 확인");
  expect(requests).toHaveLength(0);
  await field.fill("/리마인드 내일 오전 9시에 초안 확인");
  await submit.click();
  await expect(field).toBeEmpty();
  await field.fill("/remind 30m review the draft");
  await submit.click();
  await expect(field).toBeEmpty();
  expect(requests).toMatchObject([
    { at: Date.parse("2027-01-16T09:00:00+09:00"), topic: "초안 확인", locale: "ko", timeZone: "Asia/Seoul" },
    { at: now.getTime() + 1_800_000, topic: "review the draft", locale: "en", timeZone: "Asia/Seoul" },
  ]);
  expect(providerMessages).toHaveLength(0);
  const messages = ["내일 오전 9시에 초안 확인하라고 알려줘", "Remind me in 30 minutes to review the draft",
    "Remind me tomorrow at 9", "About returning the books"];
  for (const text of messages) {
    await field.fill(text);
    await submit.click();
    await expect(field).toBeEmpty();
  }
  expect(providerMessages).toMatchObject(messages.map(text => ({ text, pinkyDevice: { timeZone: "Asia/Seoul", brain: "chat" } })));
  expect(requests).toHaveLength(2);
});
