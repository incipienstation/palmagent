import { test, expect } from "@playwright/test";
import { projectConversation } from "@palmagent/shared";
import { presentTranscript, activityLabel, runInterrupted, type Activity } from "../../src/transcript";
import type { LogItem } from "../../src/hooks/useTaskStream";

const event = (key: number, kind: Exclude<LogItem["kind"], "assistant_text">, payload: unknown): LogItem =>
  ({ key, kind, event: { taskId: "task", agent: "claude", kind, payload, ts: key } });
const prose = (key: number, text: string, extra = {}): LogItem => ({ key, kind: "assistant_text", agent: "claude", text, ...extra });

test("late commentary joins Activity while unclassified prose and final answers stay visible", () => {
  const log = [prose(1, "Earlier explanation"), prose(2, "Reading files", { messageId: "m1" }),
    event(3, "status", { subtype: "assistant_message", messageId: "m1", phase: "progress" }),
    event(4, "tool_call", { name: "Read", id: "t1" }), event(5, "tool_result", { output: "Read output" }),
    prose(6, "Final answer", { messageId: "m2", phase: "final" }), event(7, "result", { result: "Final answer" })];
  const rows = presentTranscript(log, "compact", false);
  expect(rows.filter((r) => r.type === "message").map((r) => r.key)).toEqual([1, 6]);
  const group = rows.find((r): r is Activity => r.type === "activity")!;
  expect(group.items.map((it) => it.key)).toEqual([2, 3, 4, 5, 7]);
  expect(group.preview).toBeUndefined();
  expect(presentTranscript(log, "verbose", false)).toHaveLength(log.length);
});

test("questions, approvals, failures, images and repeated answers across turns survive", () => {
  const log = [event(1, "tool_call", { name: "bash", id: "t1" }),
    event(2, "tool_result", { exit_code: 1, output: "failure" }),
    event(3, "question", {}), event(4, "approval_request", {}), event(5, "output_image", {}),
    event(6, "result", { result: "Done" }), event(7, "status", { subtype: "followup", text: "Again" }),
    event(8, "result", { result: "Done" }), event(9, "result", { is_error: true, result: "Failed" }),
    event(10, "status", { subtype: "process_exit", code: 1 })];
  for (const mode of ["compact"] as const) {
    const rows = presentTranscript(log, mode, false);
    expect(rows.filter((r) => r.type === "message").map((r) => r.key)).toEqual([3, 4, 6, 7, 8]);
  }
});

test("call lifecycle updates count as one tool without a failure tally", () => {
  const log = [event(1, "tool_call", { id: "t1", name: "bash", status: "in_progress" }),
    event(2, "tool_call", { id: "t1", name: "bash", status: "failed" }),
    event(3, "tool_result", { tool_use_id: "t1", exit_code: 1 })];
  const rows = presentTranscript(log, "compact", true);
  const group = rows[0] as Activity;
  expect(activityLabel(group, "compact")).toContain("1 tool");
  expect(activityLabel(group, "compact")).toBe("Activity · 1 tool");
  expect(group.items).toEqual(log);
  expect(rows).toHaveLength(1);
});

for (const mode of ["compact"] as const) {
  test(`${mode}: repeated failures stay folded and terminal signals share one run summary`, () => {
    const log = [event(1, "status", { subtype: "turn_started" }),
      ...Array.from({ length: 12 }, (_, i) => event(i + 2, "tool_result", { tool_use_id: `tool-${i}`, exit_code: 1, output: "failed command" })),
      event(14, "error", { message: "Runner disconnected" }),
      event(15, "result", { is_error: true }),
      event(16, "status", { subtype: "process_exit", code: 1 })];
    const rows = presentTranscript(log, mode, false);
    expect(rows.map((r) => r.type)).toEqual(["activity", "failure"]);
    const failure = rows.find((r) => r.type === "failure")!;
    expect(failure.items.map((item) => item.key)).toEqual([14, 15, 16]);
    expect(runInterrupted(failure)).toBe(true);
    expect(failure.previous).toBe(false);
    expect(presentTranscript(log, "verbose", false).map((r) => r.key)).toEqual(log.map((item) => item.key));

    const continued = presentTranscript([...log,
      event(17, "status", { subtype: "followup", text: "Continue" }),
      event(18, "status", { subtype: "turn_started" }),
      event(19, "tool_result", { exit_code: 1 }), prose(20, "Finished the remaining work")], mode, false);
    expect(continued.filter((r) => r.type === "failure")).toEqual([{ ...failure, previous: true }]);
    expect(continued.filter((r) => r.type === "message").map((r) => r.key)).toEqual([17, 20]);
  });
}

test("errors without tools stay accessible and questions or steering do not imply a new run", () => {
  const error = event(1, "error", { message: "Transient request error" });
  const rows = presentTranscript([error, event(2, "question", {}),
    event(3, "status", { subtype: "answer" }), event(4, "status", { subtype: "steer" }),
    event(5, "error", { message: "Still unavailable" })], "compact", true);
  const failure = rows.find((r) => r.type === "failure")!;
  expect(failure.items.map((item) => item.key)).toEqual([1, 5]);
  expect(failure.previous).toBe(false);
  expect(runInterrupted(failure)).toBe(false);
  const next = presentTranscript([error, event(2, "status", { subtype: "turn_started" }),
    event(3, "error", { code: "turn_result_missing", message: "Codex exited before a terminal turn result." })], "compact", false);
  const failures = next.filter((r) => r.type === "failure");
  expect(failures.map((r) => r.previous)).toEqual([true, false]);
  expect(runInterrupted(failures[1])).toBe(true);
});

test("a successful terminal result quiets earlier errors without claiming their causes were resolved", () => {
  const rows = presentTranscript([event(1, "error", { message: "Temporary failure" }),
    event(2, "result", { is_error: true }), event(3, "result", { result: "Completed" })], "compact", false);
  const failure = rows.find((r) => r.type === "failure")!;
  expect(failure).toMatchObject({ completed: true, previous: false });
  expect(runInterrupted(failure)).toBe(false);
  expect(rows.filter((r) => r.type === "message").map((r) => r.key)).toEqual([3]);
});

test("interruption is determined by code, independent of provider wording", () => {
  for (const message of ["Reworded error", ""]) {
    const item = event(1, "error", { code: "turn_result_missing", message });
    expect(runInterrupted({ type: "failure", key: 1, previous: false, items: [item] })).toBe(true);
  }
  const textOnly = event(1, "error", { message: "Codex exited before a terminal turn result." });
  expect(runInterrupted({ type: "failure", key: 1, previous: false, items: [textOnly] })).toBe(false);
});

test("user stops retain real errors and raw records without an interruption warning", () => {
  const priorError = event(1, "error", { message: "Request unavailable" });
  const stopped = [priorError, event(2, "status", { subtype: "stop" }),
    event(3, "error", { code: "turn_result_missing" }),
    event(4, "result", { is_error: true, subtype: "error_during_execution" }),
    event(5, "status", { subtype: "process_exit", code: 130 })];
  const rows = presentTranscript(stopped, "compact", false);
  const failure = rows.find(row => row.type === "failure")!;
  expect(failure.items).toEqual([priorError]);
  expect(runInterrupted(failure)).toBe(false);
  expect(presentTranscript(stopped.slice(1), "compact", false)).toEqual([]);
  expect(presentTranscript(stopped, "verbose", false).map(row => row.key)).toEqual(stopped.map(item => item.key));

  const nextError = event(7, "error", { code: "turn_result_missing" });
  const continued = presentTranscript([...stopped,
    event(6, "status", { subtype: "followup", text: "Continue" }), nextError], "compact", false);
  const failures = continued.filter(row => row.type === "failure");
  expect(failures[0]).toMatchObject({ previous: true, items: [priorError] });
  expect(failures[1].items).toEqual([nextError]);
  expect(runInterrupted(failures[1])).toBe(true);

  // Stop does not hide a distinct failure received during shutdown.
  const lateError = event(6, "error", { message: "Storage failed" });
  expect(presentTranscript([...stopped, lateError], "compact", false)
    .find(row => row.type === "failure")!.items).toEqual([priorError, lateError]);
});

test("native interruptions are neutral without treating arbitrary failed results as stops", () => {
  const log = [prose(1, "Partial answer"), event(2, "result", { is_error: true, subtype: "interrupted" }),
    event(3, "status", { subtype: "process_exit", code: 130 })];
  expect(presentTranscript(log, "compact", false).map(row => row.key)).toEqual([1]);
  const failures = presentTranscript([event(1, "result", { is_error: true, subtype: "error_during_execution" })], "compact", false);
  expect(failures[0].type).toBe("failure");
});

test("old flat and paged update checkpoints migrate once while preserving cursors and keys", async () => {
  const { restoredHistory } = await import("../../src/history-checkpoint");
  const old = { ...event(7, "error", { message: "Codex exited before a terminal turn result.", extra: true }) };
  if (old.kind !== "assistant_text") old.event.agent = "codex";
  for (const input of [
    { items: [old], lastSeq: 9, before: 7 },
    { pages: [{ items: [old], cursor: 9, before: 7 }], pageParams: [null] },
  ]) {
    const migrated = restoredHistory(input)!;
    expect(migrated.pages[0].cursor).toBe(9);
    expect(migrated.pages[0].before).toBe(7);
    expect(migrated.pages[0].items[0]).toMatchObject({ key: 7, event: { payload: { code: "turn_result_missing", extra: true } } });
    expect(restoredHistory(migrated)).toEqual(migrated);
  }
  expect(old).not.toHaveProperty("event.payload.code");
});

for (const phase of ["partial", undefined] as const) test(`answers separate work in chronological order (phase=${phase})`, () => {
  const first = [event(1, "status", { subtype: "turn_started" }),
    event(2, "tool_call", { id: "before", name: "Read" }),
    prose(3, "A useful finding", { messageId: "p", phase })];
  const initial = presentTranscript(first, "compact", true);
  const log = [...first, event(4, "status", { subtype: "assistant_message", messageId: "p", phase }),
    event(5, "tool_call", { id: "after", name: "bash" }),
    event(6, "tool_result", { tool_use_id: "after", output: "done" }),
    prose(7, "The final answer", { phase: "final" }), event(8, "result", {})];
  const rows = presentTranscript(log, "compact", false);
  expect(rows.map(row => row.type)).toEqual(["activity", "message", "activity", "message"]);
  expect(rows[0].key).toBe(initial[0].key);
  expect((rows[0] as Activity).items.map(item => item.key)).toEqual([1, 2, 4]);
  expect((rows[2] as Activity).items.map(item => item.key)).toEqual([5, 6, 8]);
  const paused = presentTranscript(log.slice(0, 4), "compact", true);
  expect((paused[0] as Activity).items).toEqual((rows[0] as Activity).items);
  expect(rows.filter(row => row.type === "message").map(row => row.key)).toEqual([3, 7]);
  expect(presentTranscript(JSON.parse(JSON.stringify(log)), "compact", false)).toEqual(rows);
  expect(presentTranscript(log, "verbose", false).map(row => row.key)).toEqual(log.map(item => item.key));
});

test("approval decisions match their request even when another request is newer", () => {
  const first = { requestId: "first", tool: "bash" };
  const second = { requestId: "second", tool: "read" };
  const log = [event(1, "approval_request", first), event(2, "approval_request", second),
    event(3, "status", { subtype: "approval", decision: "deny", request: first })];
  expect(projectConversation(log, false)).toMatchObject([
    { type: "message", key: 1, approvalDecision: "deny" }, { type: "message", key: 2 },
  ]);
  expect(projectConversation(log.slice(2), false)).toMatchObject([
    { type: "message", key: 3, approvalDecision: "deny", item: { event: { payload: first } } },
  ]);
});
