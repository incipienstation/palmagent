import type { Journal } from "../../application/ports/outbound/runtime.js";
import type { Turn } from "../../domain/decision.js";
import type { PinkyJobs, Job, Delivery } from "./sqlite-jobs.js";
import type { SqliteJournal } from "./sqlite-journal.js";
import type { SqliteMemory } from "./sqlite-memory.js";

export type Jobs = Omit<PinkyJobs, "watch"> & {
  reconcile?(facts: { command: string; attempt: number; receipt?: string; roomActive: boolean; active: boolean;
    durable: boolean; settled: boolean; now: number }): "wait" | "send" | "confirm" | "conflict";
  drain?(now: number, cleanup: boolean): { pending: Job[]; deliveries: Delivery[]; expired: ReturnType<PinkyJobs["expired"]> };
};
type BrainJournal = Journal & Pick<SqliteJournal, "currentTool" | "close">;
type Memory = Pick<SqliteMemory, keyof SqliteMemory>;

// The installation uses the already running thread owner or foreground
// execution host. The child closes all three stores with its parent channel.
export function nativePinky(send: (request: object) => unknown) {
  function request<T>(store: string, op: string, params?: object): T {
    return (send({ store, op, ...params }) ?? undefined) as T;
  }
  function job<T>(op: string, params?: object): T { return request("jobs", op, params); }
  const jobs: Jobs = {
    close() {},
    reconcile: facts => job("reconcile", facts),
    drain: (now, cleanup) => job("drain", { now, cleanup }),
    enqueue: (room, id, input) => job("enqueue", { room, id, input }),
    hasWork: room => job("hasWork", { room }),
    review: room => job("review", { room }),
    setReview: (room, review) => job("setReview", { room, review }),
    ask: (id, request, prompt) => job("ask", { id, request, prompt }),
    resolve: (id, request) => job("resolve", { id, request }),
    posted: (id, key) => job("posted", { id, key }),
    prompts: id => job("prompts", { id }),
    target: (room, action) => job("target", { room, id: action.id, action: action.type, answers: action.type === "answer" ? action.answers : undefined }),
    queueDelivery: (id, key, command, body) => job("queueDelivery", { id, key, command, body }),
    deliveries: () => job("deliveries"),
    deliveryState: (command, state, reason, due = 0) => job("deliveryState", { command, state, reason, due }),
    decideStart: (id, allow) => job("decideStart", { id, allow }),
    earlierDecisionRoom: room => job("earlier", { room }),
    activity: room => job("activity", { room }),
    status: room => jobs.activity(room).jobs.slice(0, 8).map(({ id, request, state, outcome, summary, prompts }) =>
      ({ id, request, state, outcome, summary, waitingFor: prompts.map(prompt => prompt.kind) })),
    pending: () => job("pending"),
    claim: id => job("claim", { id }),
    progress: (id, summary) => job("progress", { id, summary }),
    settle: (record, expires, recover) => job("settle", { id: record.jobId, record, expires, recover }),
    result: (room, ref) => job("result", typeof ref === "number" ? { room, messageKey: ref } : { room, id: ref }),
    expired: now => job("expired", { now }),
    erased: id => job("erased", { id }),
    delivered: (id, summary, messageKey) => job("delivered", { id, summary, messageKey }),
  };
  const key = (turn: Turn) => ({ id: turn.eventId, room: turn.roomId });
  const journal: BrainJournal = {
    close() {},
    currentTool: (room, id) => request("brain", "currentTool", { room, id }),
    admit: turn => request("brain", "admit", { ...key(turn), event: turn.event }),
    read: turn => request("brain", "read", key(turn)),
    pending: () => request("brain", "pending"),
    markEnqueued: turn => request("brain", "enqueued", key(turn)),
    acknowledge: turn => request("brain", "ack", key(turn)),
    decide: (turn, step, decision) => request("brain", "decide", { ...key(turn), step, decision, tools: [], now: Date.now() }),
    commitDecision: (turn, step, decision, tools, now) =>
      request("brain", "decide", { ...key(turn), step, decision, tools, now }),
    observe: (turn, step, result) => request("brain", "observe", { ...key(turn), step, result }),
  };
  const memory: Memory = {
    close() {},
    read: () => request("memory", "read"),
    settings: () => request("memory", "settings"),
    assistant: () => request("memory", "assistant"),
    forget: (id, now) => request("memory", "forget", { id, now }),
    apply: change => request("memory", "apply", { change }),
    configure: change => request("memory", "configure", { change, now: Date.now() }),
    claim: (revision, now) => request("memory", "claim", { revision, now }),
    reviewed: (digest, now, wait) => request("memory", "reviewed", { digest, now, wait }),
  };
  return { jobs, journal, memory, watch: () => job<void>("watch") };
}
export type NativePinky = ReturnType<typeof nativePinky>;
