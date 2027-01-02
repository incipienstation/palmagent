import { pinkyThreadStore } from "./native-pinky-threads.js";
import { toUSVString } from "node:util";
import { NativeTaskRecords } from "./native-task-records.js";
import { NativeAttachmentIndex } from "./native-attachment-index.js";
import { taskToRow } from "./sqlite-tasks.js";
import type { AgentEvent, PushSubscriptionJson, Repo, TaskState } from "@palmagent/shared";
import type { TaskEventBatches, AssignedEvent, BatchProjection, SessionImport, ProviderLine } from "../../application/ports/outbound/event-batches.js";
import { NativeTaskMetadata } from "./native-task-metadata.js";
import { NativeCommandChannel } from "../../../../platform/ipc/native-command-channel.js";
import { MessageConflict } from "../../domain/message-policy.js";
import { ApplicationError } from "../../../../kernel/errors.js";
import type { CreationFacts, InputReceipt, ActionEffect, ActionRequest, SharedObservation, QueueOperation, QueueReceipt, RecoveryResult, RetainedTurns, TurnTicket, TurnDisposition, TurnObservation } from "../../application/ports/outbound/retained-turns.js";

/** The child inherits the coordinator's locked open file description. Keeping
 * this handoff synchronous prevents provider callbacks from running before commit. */
export class NativeRetainedTurns implements RetainedTurns, TaskEventBatches {
  readonly pinky = pinkyThreadStore(body => this.command({ ...body, kind: "pinky" }));
  readonly records = new NativeTaskRecords((taskId, query) => this.command({ kind: "records", taskId, query }),
    work => this.transaction(work, true));
  readonly attachments: NativeAttachmentIndex;
  readonly metadata = new NativeTaskMetadata(changes => this.command({ kind: "lifecycle", changes }) as number | null);
  private readonly channel: NativeCommandChannel;
  private journalChanged?: () => void;
  readonly openJournal = (directory: string, wake: () => void) => {
    this.journalChanged = wake;
    this.command({ kind: "openJournal", directory });
    return { request: (request: object) => this.command({ kind: "journal", request }) };
  };
  constructor(binary: string, database: string, lease: number, onFailure?: () => void, directory?: string, jobsChanged?: () => void) {
    this.attachments = new NativeAttachmentIndex(database, body => this.command(body), work => this.transaction(work));
    this.channel = new NativeCommandChannel(binary, ["task-command", database, ...(directory ? [directory] : [])], lease, onFailure,
      jobsChanged ?? (() => this.journalChanged?.()));
  }
  bootstrap(): void { this.command({ kind: "bootstrap" }); }
  replyCaptures() {
    return this.command({ kind: "replyCaptures" }) as ReturnType<RetainedTurns["replyCaptures"]>;
  }
  captured(taskId: string, revision: number): void { this.command({ kind: "captured", taskId, revision }); }
  planCreation(facts: CreationFacts) {
    return this.command({ kind: "planCreation", ...facts }) as ReturnType<RetainedTurns["planCreation"]>;
  }
  settleInput(taskId: string, receipt: InputReceipt) {
    const result = this.command({ kind: "settleInput", taskId, ...receipt }) as TaskState["status"] | null | { conflict: string };
    if (result && typeof result === "object") throw new ApplicationError("conflict", result.conflict);
    return result;
  }
  finishTurn(taskId: string, failed: boolean, now: number, error?: string) {
    return this.command({ kind: "finishTurn", taskId, failed, now, error }) as TaskState["status"];
  }
  creation(id: string, repo: string, agent: string, prompt: string) {
    return this.command({kind: "creation", id, repo, agent, prompt}) as boolean | null;
  }
  editTask(taskId: string, edit: Parameters<RetainedTurns["editTask"]>[1]) {
    const result = this.command({ kind: "editTask", taskId, ...edit, now: Date.now() }) as ReturnType<RetainedTurns["editTask"]> & { conflict?: string };
    if (result.conflict) throw new ApplicationError("conflict", result.conflict);
    return result;
  }
  taskAction(id: string, request: ActionRequest) {
    const reply = this.command({kind: "taskAction", id, request}) as {effect: ActionEffect; conflict?: string};
    if (reply.conflict) throw new ApplicationError("conflict", reply.conflict);
    return reply.effect;
  }
  sharedSnapshot(taskId: string, observation: SharedObservation) {
    return this.command({kind: "sharedSnapshot", taskId, observation}) as ReturnType<RetainedTurns["sharedSnapshot"]>;
  }
  readonly spaces = {
    discoveredRepoIds: (paths: string[]) => this.command({ kind: "discoveredRepoIds", paths }) as [string, string][],
    insertRepo: (repo: Repo) => { this.command({ kind: "spaceCatalog", mutation: { ...repo, kind: "register" } }); },
    registerRepo: (repo: Repo) => this.command({ kind: "spaceCatalog", mutation: { ...repo, kind: "registerIfAbsent" } }) as Repo | null,
    setRepoBaseRef: (id: string, baseRef: string) => { this.command({ kind: "spaceCatalog", mutation: { kind: "setBaseRef", id, baseRef } }); },
    deleteRepo: (id: string) => { this.command({ kind: "spaceCatalog", mutation: { kind: "remove", id } }); },
  };
  upsertPushSub(sub: PushSubscriptionJson, now: number): void {
    this.command({kind: "subscription", operation: {kind: "save", endpoint: sub.endpoint, body: JSON.stringify(sub), now}});
  }
  deletePushSub(endpoint: string): void { this.command({kind: "subscription", operation: {kind: "delete", endpoint}}); }
  listPushSubs(): PushSubscriptionJson[] {
    return (this.command({kind: "subscription", operation: {kind: "list"}}) as string[]).map(body => JSON.parse(body));
  }
  close(): Promise<void> { this.attachments.isOpen = false; return this.channel.close(); }

  assistant(request: object): unknown { return this.command({ kind: "assistant", request }); }

  terminalTicket(token: string, id: string, directory: string) {
    return this.command({ kind: "terminalTicket", token, id, directory }) as { ticket: string; protocol: 1 };
  }
  requestPush(request: object): unknown { return this.command({ ...request, kind: "push" }); }
  requestAuth(body: object): unknown { return this.command({ ...body, kind: "auth" }); }

  private command(body: object): unknown {
    const reply = this.channel.request(body) as { ok: boolean; value?: unknown; error?: string };
    if (!reply.ok) throw new Error(reply.error ?? "Native Task command failed");
    return reply.value;
  }

  recover(live: string[], reattach: (taskId: string) => void, now: number, legacy?: boolean): RecoveryResult {
    const planned = this.command({ kind: "plan", live, legacy });
    if (!Array.isArray(planned) || !planned.every(id => typeof id === "string")) throw new Error("Invalid native recovery plan");
    for (const id of planned) reattach(id);
    const result = this.command({ kind: "recover", attached: planned, now }) as RecoveryResult;
    if (!Array.isArray(result.reattached) || !Array.isArray(result.recovered)) throw new Error("Invalid native recovery receipt");
    return result;
  }

  transaction<T>(work: () => T, readOnly = false): T {
    this.command({ kind: "taskTransaction", action: readOnly ? "beginRead" : "begin" });
    try {
      const result = work();
      this.command({ kind: "taskTransaction", action: "commit" });
      return result;
    } catch (error) {
      this.command({ kind: "taskTransaction", action: "rollback" });
      throw error;
    }
  }

  private insert(task: TaskState, dispatch?: string) {
    const row = JSON.stringify(taskToRow(task), (_key, value) => typeof value === "string" ? toUSVString(value) : value);
    return this.command({ kind: "create", row, dispatch });
  }
  dispatch<T>(task: TaskState, prompt: (attachments?: T) => unknown, save?: () => T | undefined) {
    const status = (payload: unknown): AgentEvent => ({
      taskId: task.taskId, agent: task.agent, kind: "status", payload, ts: task.createdAt,
    });
    if (save) return this.transaction(() => {
      this.insert(task);
      return this.append(task.taskId, [status(prompt(save()))], undefined, {})[0];
    });
    const event = status(prompt());
    const row = this.insert(task, JSON.stringify(event.payload)) as AssignedEvent;
    return { ...row, event };
  }
  create<T>(task: TaskState, prepareFiles?: () => T): T | undefined {
    const insert = () => {
      this.insert(task);
      return prepareFiles?.();
    };
    return prepareFiles ? this.transaction(insert) : insert();
  }

  append(taskId: string, events: AgentEvent[], rawSeq: number | undefined, metadata: BatchProjection, session?: SessionImport, provider?: ProviderLine) {
    const records = events.map(event => ({ kind: event.kind, payload: JSON.stringify(event.payload ?? null), ts: event.ts }));
    const assigned = this.command({ kind: "append", taskId, events: records, rawSeq, session, provider, metadata, now: Date.now() }) as AssignedEvent[];
    return assigned.map(({ id, seq }, i) => ({ id, seq, event: events[i] }));
  }

  track(taskId: string, runId: string | null, baseline: number) {
    return this.command({ kind: "track", taskId, runId, baseline }) as TurnTicket;
  }
  observe(ticket: TurnTicket, event: TurnObservation, expectedSession?: string, observedSession?: string, rawSeq?: number) {
    return this.command({ kind: "observe", ticket, event, expectedSession, observedSession, rawSeq }) as TurnDisposition;
  }
  end(ticket: TurnTicket, compacting = false, steerRestart = false) {
    return this.command({ kind: "end", ticket, compacting, steerRestart }) as ReturnType<RetainedTurns["end"]>;
  }

  readyAt(taskId: string, now: number) {
    return this.command({ kind: "readyAt", taskId, now }) as number | null;
  }
  queue(taskId: string, operation: QueueOperation, preview = false): QueueReceipt {
    const reply = this.command({ kind: "queue", taskId, operation: JSON.stringify({ ...operation, preview }) }) as {
      conflict?: string; changed: boolean; runId: string | null; claimed?: string; receipt?: QueueReceipt["receipt"];
    };
    if (reply.conflict) throw new MessageConflict(reply.conflict);
    return { changed: reply.changed, runId: reply.runId, receipt: reply.receipt,
      claimed: reply.claimed ? JSON.parse(reply.claimed) : undefined };
  }

  start(taskId: string, runId: string, now: number): void {
    this.command({ kind: "start", taskId, runId, now });
  }
}
