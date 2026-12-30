import type { CreateTaskRequest, TaskState, CreateRoutineRequest, UpdateRoutineRequest } from "@palmagent/shared";
import type { RoutineUseCases } from "../ports/inbound/routine-use-cases.js";
import { ApplicationError } from "../../../../kernel/errors.js";
import type { RoutineTaskUseCases } from "../ports/outbound/routines.js";
import type { AgentDispatch, DispatchSettlement, RoutineRuntime, RoutineStatus } from "../ports/outbound/routine-runtime.js";
import type { RoutineService } from "./routine-service.js";
import type { TaskEventPublisher } from "../../../../kernel/events.js";

/** All mutations target the native owner. Only the ready Tasks coordinator delivers agent runs. */
export class IndependentRoutines implements RoutineUseCases {
  private subscription?: AbortController;
  private ticking?: Promise<void>;
  private deliveries = new Map<number, Promise<DispatchSettlement>>();
  private refreshing?: Promise<void>;
  private closed = false;
  private observed?: RoutineStatus;
  private scripts = 0;
  constructor(private readonly local: RoutineService, private readonly native: RoutineRuntime,
    private readonly events: Pick<TaskEventPublisher, "emitReadChange">, private readonly tasks: RoutineTaskUseCases & { createdTask(req: CreateTaskRequest): TaskState | undefined }) {}
  get activeScriptCount() { return this.scripts; }
  get updateBlockingScriptCount() { return 0; }
  async initialize() {
    await this.refresh();
    const pending = await this.native.agentTick(true);
    // Keep the API available if an admitted request's receipt is temporarily unwritable.
    await this.drain(pending).catch(() => {});
  }
  start() {
    if (this.subscription) return;
    this.closed = false;
    this.subscription = new AbortController();
    this.ticking = this.follow(this.subscription.signal);
  }
  private async follow(signal: AbortSignal) {
    while (!signal.aborted) {
      try {
        for await (const status of this.native.changes(signal)) {
          if (signal.aborted) return;
          const replaced = this.observed?.instance !== status.instance;
          if (replaced) await this.refresh();
          if (this.observed?.instance !== status.instance) break;
          this.observe(status);
          if (status.agent || replaced) {
            if (this.tasks.updating) break;
            await this.drain(await this.native.agentTick(replaced));
          }
        }
      } catch { /* Reconnect to the retained owner after a failed delivery or restart. */ }
      if (!signal.aborted) await new Promise<void>(resolve => {
        const done = () => { clearTimeout(timer); signal.removeEventListener("abort", done); resolve(); };
        const timer = setTimeout(done, 1000);
        signal.addEventListener("abort", done, { once: true });
      });
    }
  }
  async stop() {
    this.closed = true;
    this.subscription?.abort();
    this.subscription = undefined;
    await this.ticking;
    await Promise.allSettled(this.deliveries.values());
  }
  private async drain(dispatch: AgentDispatch | null) {
    while (dispatch && !this.closed && !this.tasks.updating) {
      const settled = await this.deliver(dispatch, true);
      dispatch = settled.next === undefined ? await this.native.nextDispatch() : settled.next;
    }
  }
  private deliver(dispatch: AgentDispatch, includeNext: boolean): Promise<DispatchSettlement> {
    const current = this.deliveries.get(dispatch.id);
    if (current) return current;
    const sending = this.send(dispatch, includeNext).finally(() => this.deliveries.delete(dispatch.id));
    this.deliveries.set(dispatch.id, sending);
    return sending;
  }
  private async send(dispatch: AgentDispatch, includeNext: boolean) {
    if (this.closed || this.tasks.updating) throw new ApplicationError("service_unavailable", "Task admission is paused");
    // A pending v1 admission may predate the explicit local account.
    const request = dispatch.task.accountId ? dispatch.task : { ...dispatch.task, accountId: "local-" + dispatch.task.agent };
    let receipt: { taskId?: string; note?: string };
    try {
      receipt = { taskId: this.tasks.createTask(request).taskId };
    } catch (error) {
      if (error instanceof ApplicationError && ["service_unavailable", "update_in_progress"].includes(error.code)) throw error;
      // A post-commit failure may leave a real Task. A disconnected Tasks owner
      // cannot confirm absence and its pending receipt is retried on the next notification.
      const committed = this.tasks.createdTask(request);
      receipt = committed ? { taskId: committed.taskId } : { note: error instanceof Error ? error.message : String(error) };
    }
    const settled = await this.native.settleDispatch(dispatch.id, receipt, includeNext);
    if (settled.status && settled.status.instance === this.observed?.instance) this.observe(settled.status);
    return settled;
  }
  private refresh(): Promise<void> {
    if (this.closed) return Promise.resolve();
    this.refreshing ??= this.readStatus().finally(() => { this.refreshing = undefined; });
    return this.refreshing;
  }
  private async readStatus() {
    this.observe(await this.native.status());
  }
  private observe(status: RoutineStatus) {
    if (this.closed) return;
    if (this.observed?.instance === status.instance && this.observed.revision > status.revision) return;
    this.scripts = status.activeScripts;
    if (this.observed?.instance !== status.instance || this.observed.revision !== status.revision) {
      this.observed = status;
      this.events.emitReadChange({ type: "read-change", routines: true });
    }
  }
  private async changed<T>(operation: Promise<T>): Promise<T> {
    const result = await operation;
    // A read started before this mutation may still contain the previous count.
    // Settle it first, then refresh so health and read invalidations reflect admission.
    await this.refreshing?.catch(() => {});
    await this.refresh().catch(() => {});
    // A failed observation must not turn a confirmed mutation into a retryable failure.
    return result;
  }
  context() { return this.local.context(); }
  // Read the shared committed projection without a scheduler round trip.
  list() { return this.local.list(); }
  get(id: string) { return this.local.get(id); }
  create(input: CreateRoutineRequest) { return this.changed(this.native.create(input)); }
  update(id: string, input: UpdateRoutineRequest) { return this.changed(this.native.update(id, input)); }
  remove(id: string) { return this.changed(this.native.remove(id)); }
  async runNow(id: string) {
    const { routine, dispatch } = await this.native.run(id);
    // An admitted run survives a disconnected receipt and will be retried by the coordinator.
    if (dispatch) {
      const settled = await this.deliver(dispatch, false).catch(() => undefined);
      if (settled?.status && settled.status.instance === this.observed?.instance) return routine;
    }
    return this.changed(Promise.resolve(routine));
  }
  stopRun(id: string) { return this.changed(this.native.stop(id)); }
  runs(id: string, limit?: number) { return this.local.runs(id, limit); }
}
