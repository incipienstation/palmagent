import { randomUUID } from "node:crypto";
import type { ExecutionCommand, ExecutionCommandResult } from "@palmagent/shared/executions";
import { ExecutionStore, type ExecutionRecord } from "./execution-store.js";
import { admitExecutions, type ExecutionLauncher } from "./execution-launch.js";
import { watchExecutions } from "./execution-wake.js";
import { processIdentity } from "../../../../platform/process/identity.js";
import type { AgentKind } from "@palmagent/shared";
import type { ExecutionControlState, Emit, RawEvent, StartArgs } from "../../domain/execution.js";
import type { ExecutionRunner, RunnerBackend } from "../../application/ports/inbound/execution.js";
import type { RunHandle } from "../../domain/run-handle.js";

/** Replaceable view client. Closing it never closes provider stdin or signals a host. */
export class ExecutionBackend implements RunnerBackend {
  readonly independent = true;
  readonly store: ExecutionStore;
  private dispose = () => { clearTimeout(this.retry); if (this.wake) clearImmediate(this.wake); };
  private handles = new Map<string, ExecutionHandle>();
  private closed = false;
  private retry?: NodeJS.Timeout;
  private retryAt = 0;
  private wake?: NodeJS.Immediate;
  private schedule() {
    if (!this.closed) this.wake ??= setImmediate(() => { this.wake = undefined; this.reconcile(); });
  }
  // Retry only while work is outstanding. A pending launch may have
  // succeeded without an acknowledgement, so never reset its identity.
  private retryPending(delay = 1000) {
    const at = performance.now() + delay;
    if (!this.store.native || this.closed || this.retry && this.retryAt <= at) return;
    clearTimeout(this.retry);
    this.retryAt = at;
    this.retry = setTimeout(() => { this.retry = undefined; this.reconcile(); }, delay);
    this.retry.unref();
  }
  constructor(directory: string, private readonly releaseDirectory: string, private readonly node: string,
    private readonly concurrency: number, private readonly launch?: ExecutionLauncher,
    openJournal?: (directory: string, wake: () => void) => { request(body: object): unknown },
    private readonly onJournalFailure?: () => void) {
    this.store = new ExecutionStore(directory, !!openJournal);
    try {
      if (openJournal) this.store.connect(() => openJournal(directory, () => { this.schedule(); for (const wake of this.workerObservers) wake(); }));
      this.store.setCapacity(concurrency);
      this.store.sweepFiles();
      if (!openJournal) this.dispose = watchExecutions(directory, () => this.reconcile());
    }
    catch (error) { this.store.close(); throw error; }
  }
  eraseWorkerOutput(execution: string, job: string) { return this.store.eraseWorkerOutput(execution, job); }
  private workerObservers = new Set<() => void>();
  observeWorkerReceipts(callback: () => void) {
    this.workerObservers.add(callback);
    return () => { this.workerObservers.delete(callback); };
  }
  workerReceipt(execution: string, id: string) { return this.store.command(execution, id)?.result; }
  saveControl(taskId: string, state: ExecutionControlState) {
    this.store.saveControl(taskId, state);
    if (this.store.controlsPending) this.retryPending();
  }
  loadControl(taskId: string) {
    const state = this.store.loadControl(taskId) as ExecutionControlState | undefined;
    if (this.store.controlsPending) this.retryPending();
    return state;
  }
  agentRunner(agent: AgentKind): ExecutionRunner {
    return { agent, start: (args, emit) => this.open(agent, args, emit) };
  }
  private open(agent: AgentKind, args: StartArgs, emit: Emit): RunHandle {
    const record = args.reattach ? this.store.latest(args.taskId, false) : this.store.reserve({
      taskId: args.taskId, agent, cwd: args.cwd, prompt: args.prompt, images: args.images,
      additionalDirectories: args.additionalDirectories, pinkyTool: args.pinkyTool, resumeId: args.resumeId, providerHome: args.providerHome, permission: args.permission,
      model: args.model, effort: args.effort, messageId: args.messageId, interactive: args.interactive,
      operation: args.operation,
    }, this.releaseDirectory, this.node, args.skills ?? [], args.executionId, args.ephemeral);
    if (!record) throw new Error("Execution identity is unavailable; it will not be resumed automatically");
    if (record.taskId !== args.taskId || record.args.agent !== agent || (args.executionId && record.id !== args.executionId)) {
      throw new Error("The retained execution does not match this turn; refusing to attach");
    }
    const handle = new ExecutionHandle(this.store, record, emit, () => this.schedule());
    this.handles.set(args.taskId, handle);
    // Once reserved, only reconciliation may retry admission. A transient
    // lock must not report a failed start for work that will still launch.
    if (!args.reattach) this.admit();
    // Give the caller time to register the handle and its completion listener.
    queueMicrotask(() => this.reconcile());
    return handle;
  }
  private reconcile() {
    if (this.closed) return;
    let needsRetry = false;
    try { this.store.flushControls(); }
    catch {
      console.error(JSON.stringify({ event: "execution_control_flush_failed" }));
      needsRetry = true;
    }
    for (const handle of this.handles.values()) {
      try { handle.reconcile(); }
      catch (error) {
        // Never consume across a gap or mistake an unreadable journal for
        // an exit. Leave durable work for the replacement coordinator.
        const code = (error as NodeJS.ErrnoException)?.code;
        if (code === "JOURNAL_READ_FAILED" || error instanceof SyntaxError) {
          console.error(JSON.stringify({ event: "execution_journal_read_failed" }));
          if (!this.onJournalFailure) throw error;
          this.onJournalFailure();
          return;
        }
        if (code !== "SQLITE_BUSY") console.error(JSON.stringify({ event: "execution_delivery_failed" }));
        needsRetry = true;
      }
    }
    const launchDelay = this.admit();
    if (needsRetry || this.store.controlsPending) this.retryPending();
    else if (launchDelay) this.retryPending(launchDelay);
    else {
      clearTimeout(this.retry);
      this.retry = undefined;
    }
  }
  private admit() {
    try { return admitExecutions(this.store, this.concurrency, this.launch) ? 5000 : undefined; }
    catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== "SQLITE_BUSY") console.error(JSON.stringify({ event: "execution_admission_failed" }));
      return 1000;
    }
  }
  async listLive(): Promise<string[]> {
    return this.store.taskIds();
  }
  release(taskId: string) { this.handles.get(taskId)?.close(); this.handles.delete(taskId); }
  close() {
    this.closed = true; this.dispose();
    for (const handle of this.handles.values()) handle.close();
    this.handles.clear();
    try { this.store.flushControls(); } finally { this.store.close(); }
  }
}

class ExecutionHandle implements RunHandle {
  private cursor = 0;
  private ended = false;
  private complete!: () => void;
  private waiters = new Map<string, { resolve: (result: "delivered" | "rejected" | "unknown") => void; timer: NodeJS.Timeout }>();
  readonly done = new Promise<void>((resolve) => { this.complete = resolve; });
  // The control handle outlives launch. Retain no file bodies or prompt here.
  private readonly id: string;
  private readonly agent: AgentKind;
  private readonly supportsSkills: boolean;
  constructor(private readonly store: ExecutionStore, record: ExecutionRecord, private readonly emit: Emit, private readonly wake: () => void) {
    this.id = record.id;
    this.agent = record.args.agent;
    this.supportsSkills = record.skills !== undefined;
  }
  reconcile() {
    if (this.ended) return;
    if (this.store.native) {
      const page = this.store.page(this.id, this.cursor, [...this.waiters.keys()], this.emit.committed && this.emit.projection?.());
      if (page.commit) {
        // A downstream failure may retry delivery, never the committed write.
        this.cursor = page.commit.through;
        this.emit.committed!(page.commit);
      }
      for (const row of page.rows) {
        this.emit(JSON.parse(row.body) as RawEvent, row.seq);
        this.cursor = row.seq;
      }
      // Advance only after all retained evidence callbacks have succeeded.
      if (page.replayedThrough !== undefined) this.cursor = page.replayedThrough;
      if (this.cursor < page.lastSeq) { this.wake(); return; }
      for (const [id, result] of Object.entries(page.receipts)) {
        const waiter = this.waiters.get(id);
        if (!waiter || result === "accepted") continue;
        clearTimeout(waiter.timer); this.waiters.delete(id); waiter.resolve(result);
      }
      if (page.state === "finished" || page.state === "lost") { this.ended = true; this.complete(); }
      return;
    }
    let current = this.store.progress(this.id);
    if (current.state === "running" && current.pid && current.identity && processIdentity(current.pid) !== current.identity) {
      this.store.append(current.id, { taskId: current.taskId, kind: "status", payload: { subtype: "process_exit", code: -1 } });
      this.store.finish(current.id, true);
      current = this.store.progress(current.id);
    }
    for (const row of this.store.events(current.id, this.cursor)) {
      this.emit(row.event, row.seq); this.cursor = row.seq;
    }
    for (const [id, waiter] of this.waiters) {
      const receipt = this.store.command(current.id, id);
      if (receipt && receipt.result !== "accepted") {
        // A delivered answer and its state event commit together. Project the
        // event before resolving HTTP, even if it arrived during this read.
        if (this.cursor < this.store.progress(current.id).lastSeq) { setImmediate(() => this.reconcile()); return; }
        clearTimeout(waiter.timer); this.waiters.delete(id); waiter.resolve(receipt.result);
      }
    }
    if (this.cursor < current.lastSeq) { setImmediate(() => this.reconcile()); return; }
    if (current.state === "finished" || current.state === "lost") { this.ended = true; this.complete(); }
  }
  private command(body: ExecutionCommand, id: string = randomUUID()): ExecutionCommandResult {
    if (this.ended) return "rejected";
    return this.store.enqueue(this.id, id, body);
  }
  private async deliveredCommand(body: ExecutionCommand, id: string, accepted?: () => void): Promise<"delivered" | "rejected" | "unknown"> {
    const result = this.command(body, id);
    if (result !== "accepted") return result;
    accepted?.();
    return new Promise((resolve) => {
      const timer = setTimeout(() => { this.waiters.delete(id); resolve("unknown"); }, 15_000);
      this.waiters.set(id, { resolve, timer });
    });
  }
  workerCommand: RunHandle["workerCommand"] = async (id, body, accepted) => {
    if (body.kind === "cancel" && this.store.cancelBeforeStart(this.id)) return "delivered";
    return this.deliveredCommand(body, id, accepted);
  };
  send = (text: string, images: StartArgs["images"], messageId: string, skills?: StartArgs["skills"]) => {
    // Runs retained from older packages do not carry this capability marker.
    // Their command parser would silently discard a newly added skills field.
    if (skills?.length && !this.supportsSkills) return Promise.resolve("rejected" as const);
    return this.deliveredCommand({ kind: "send", text, images, messageId, skills }, messageId);
  };
  steer = (text: string, images?: StartArgs["images"]) => this.agent === "claude" && this.command({ kind: "steer", text, images }) !== "rejected";
  interrupt = () => this.agent !== "codex" && this.command({ kind: "interrupt" }) !== "rejected";
  approve = (decision: string, scope?: string, requestId?: string) => this.command({ kind: "approve", decision, scope, requestId }) !== "rejected";
  confirmApproval = async (decision: "approve" | "deny", requestId: string, scope?: string) =>
    await this.deliveredCommand({ kind: "approve", decision, requestId, scope,
      recordReceipt: this.store.native ? true : undefined }, randomUUID()) === "delivered";
  answer: RunHandle["answer"] = async (answer) =>
    await this.deliveredCommand({ kind: "answer", answer }, `answer:${answer.requestId}:${randomUUID()}`) === "delivered";
  cancel = () => {
    if (!this.store.cancelBeforeStart(this.id)) this.command({ kind: "cancel" });
  };
  close() {
    this.ended = true;
    for (const waiter of this.waiters.values()) { clearTimeout(waiter.timer); waiter.resolve("unknown"); }
    this.waiters.clear();
    // Do not settle done: shutdown is not the end of the invocation.
  }
}
