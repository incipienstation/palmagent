import { schemaSQL } from "../../../../platform/sqlite/migrations/schema.js";
import { SelectedSkillsSchema, type SkillSelection } from "@palmagent/shared";
import Database from "better-sqlite3";
import { randomUUID, createHash } from "node:crypto";
import { closeSync, fsyncSync, openSync, readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { ensurePrivateDirectory, ensurePrivateFile, writePrivateFileAtomic } from "../../../../platform/filesystem/private-files.js";
import { processIdentity } from "../../../../platform/process/identity.js";
import { ExecutionStartSchema, ExecutionIdSchema, ExecutionCommandSchema, EXECUTION_PROTOCOL, type ExecutionStart, type ExecutionCommand, type ExecutionCommandResult } from "@palmagent/shared/executions";
import type { Emit, RawEvent, JournalCommit } from "../../domain/execution.js";
import { prepareFiles, releaseFiles, restoreFiles, sweepFiles } from "./execution-files.js";
import { NativeCommandChannel } from "../../../../platform/ipc/native-command-channel.js";
import { notifyExecutionCommands } from "./execution-wake.js";

export interface ExecutionRecord {
  id: string; taskId: string; protocol: number; release: string; node: string;
  skills?: SkillSelection[];
  ephemeral?: boolean;
  args: ExecutionStart; state: "queued" | "starting" | "running" | "finished" | "lost";
  pid: number | null; identity: string | null; question: string | null; lastSeq: number;
}
const descriptor = (args: ExecutionStart) => JSON.stringify({ ...args, prompt: "", images: undefined });

interface Stored extends Omit<ExecutionRecord, "args"> { args: string }
export interface CommandRecord { id: string; execution: string; body: ExecutionCommand; result: ExecutionCommandResult }

/** Stable execution authority. Web/product database migrations never touch it. */
export class ExecutionStore {
  readonly db: Database.Database;
  constructor(readonly directory: string, nativeBootstrap = false) {
    ensurePrivateDirectory(directory);
    const path = join(directory, "executions.sqlite");
    this.db = new Database(path);
    ensurePrivateFile(path);
    this.db.pragma("busy_timeout = 5000");
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("synchronous = FULL");
    if (nativeBootstrap) return;
    const version = this.db.pragma("user_version", { simple: true });
    if (version !== 0 && version !== EXECUTION_PROTOCOL) { this.db.close(); throw new Error("Unsupported execution store version"); }
    this.db.exec(schemaSQL("journal"));
    if (version === 0) this.db.pragma(`user_version = ${EXECUTION_PROTOCOL}`);
  }
  private channel?: { request(body: object): unknown; requestAsync?(body: object): Promise<unknown>; close?(): Promise<void> };
  get native() { return !!this.channel; }
  // The adapter restores file-backed inputs. The Go peer owns journal
  // transitions once attached, including command receipts.
  attachJournal(binary: string, wake: () => void, failed: () => void, host: string) {
    this.connect(() => new NativeCommandChannel(binary, ["execution-journal", this.directory, host], wake, failed));
  }
  connect(open: () => { request(body: object): unknown }) {
    if (this.channel) throw new Error("Execution journal already attached");
    this.channel = open();
    if (this.request({ op: "hello" }) !== EXECUTION_PROTOCOL) throw new Error("Incompatible execution journal");
  }
  private request<T>(message: object): T {
    return this.receipt<T>(this.channel!.request(message));
  }
  private receipt<T>(raw: unknown): T {
    const reply = raw as { ok: boolean; value: T; code?: string; error?: string };
    if (!reply.ok) throw Object.assign(new Error(reply.error ?? "Execution journal request failed"), { code: reply.code });
    return reply.value;
  }
  assistant(pinky: object) { return this.request({ op: "assistant", pinky }); }
  page(id: string, after: number, receipts: string[], project?: ReturnType<NonNullable<Emit["projection"]>>) {
    const page = this.request<{ state: ExecutionRecord["state"]; lastSeq: number;
      commit?: JournalCommit; replayedThrough?: number; rows: { seq: number; body: string }[];
      receipts: Record<string, ExecutionCommandResult> }>({ op: "page", id, after, receipts, project });
    if (page.state === "lost") releaseFiles(this.directory, id);
    return page;
  }
  async provider(record: ExecutionRecord, expected: string | undefined, events: RawEvent[]) {
    const session = events[0].sessionId;
    const message = { op: "provider", id: record.id, taskId: record.taskId, session, expected,
      ownerKey: session && !expected ? this.ownerKey(record.args, session) : undefined,
      events: events.map(event => JSON.stringify(event)) };
    if (!this.channel?.requestAsync) return this.request<boolean>(message);
    return this.receipt<boolean>(await this.channel.requestAsync(message));
  }
  publish(id: string, events: RawEvent[]) {
    return this.request<number>({ op: "events", id, events: events.map(event => JSON.stringify(event)) });
  }
  close() { void this.channel?.close?.(); this.db.close(); }
  sweepFiles() {
    const lookup = this.db.prepare("SELECT state FROM executions WHERE id=?").pluck();
    sweepFiles(this.directory, id => lookup.get(id) as string | undefined);
  }
  // Only the API owner (under runtime.lock) writes controls. If an execution
  // host holds SQLite, durably stage the latest snapshot before returning.
  private readonly pendingControls = new Map<string, string>();
  private pendingPath(taskId: string) {
    return join(this.directory, createHash("sha256").update(taskId).digest("hex") + ".control");
  }
  private writeControl(taskId: string, body: string): boolean {
    if (this.native) return this.request<boolean>({ op: "saveControl", taskId, body });
    const timeout = this.db.pragma("busy_timeout", { simple: true }) as number;
    try {
      this.db.pragma("busy_timeout = 0");
      this.db.prepare("INSERT INTO control_state VALUES (?,?) ON CONFLICT(taskId) DO UPDATE SET body=excluded.body").run(taskId, body);
      return true;
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === "SQLITE_BUSY" || code?.startsWith("SQLITE_BUSY_")) return false;
      throw error;
    } finally { this.db.pragma(`busy_timeout = ${timeout}`); }
  }
  saveControl(taskId: string, state: unknown) {
    const body = JSON.stringify(state);
    if (!this.pendingControls.has(taskId)) {
      if (this.writeControl(taskId, body)) return;
      console.error(JSON.stringify({ event: "execution_control_deferred", code: "SQLITE_BUSY" }));
    }
    // Replace an older pending snapshot first, even if SQLite is writable again.
    writePrivateFileAtomic(this.pendingPath(taskId), body);
    this.pendingControls.set(taskId, body);
  }
  get controlsPending() { return this.pendingControls.size > 0; }
  flushControls() {
    for (const [taskId, body] of this.pendingControls) {
      if (!this.writeControl(taskId, body)) return;
      // A crash before unlink can only repeat the same idempotent upsert.
      try { unlinkSync(this.pendingPath(taskId)); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
      // Persist the removal before accepting newer direct writes.
      const directory = openSync(this.directory, "r");
      try { fsyncSync(directory); } finally { closeSync(directory); }
      this.pendingControls.delete(taskId);
      console.error(JSON.stringify({ event: "execution_control_recovered" }));
    }
  }
  loadControl(taskId: string): unknown {
    try {
      const body = readFileSync(this.pendingPath(taskId), "utf8");
      this.pendingControls.set(taskId, body);
      return JSON.parse(body);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    if (this.native) {
      const body = this.request<string | null>({ op: "loadControl", taskId });
      return body ? JSON.parse(body) : undefined;
    }
    const row = this.db.prepare("SELECT body FROM control_state WHERE taskId=?").get(taskId) as { body: string } | undefined;
    return row ? JSON.parse(row.body) : undefined;
  }
  // Reconciliation and command delivery must never decode historical attachments.
  progress(id: string) {
    const row = this.db.prepare("SELECT id,taskId,state,pid,identity,lastSeq,question FROM executions WHERE id=?").get(id) as
      Pick<ExecutionRecord, "id" | "taskId" | "state" | "pid" | "identity" | "lastSeq" | "question"> | undefined;
    if (!row) throw new Error("Execution not found");
    return row;
  }
  taskIds(): string[] {
    // Include finished executions for replay after an API outage.
    return this.db.prepare("SELECT taskId FROM executions GROUP BY taskId ORDER BY MIN(rowid)").pluck().all() as string[];
  }
  get(id: string, includeInput = true): ExecutionRecord {
    const row = this.db.prepare("SELECT e.*, t.execution AS temporary FROM executions e LEFT JOIN ephemeral_executions t ON t.execution=e.id WHERE e.id=?")
      .get(id) as (Stored & { temporary: string | null }) | undefined;
    if (!row) throw new Error("Execution not found");
    const selected = this.db.prepare("SELECT body FROM skill_inputs WHERE execution=?").get(id) as { body: string } | undefined;
    if (includeInput && row.state !== "finished" && row.state !== "lost" && this.db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='launch_inputs'").get()) {
      const input = this.db.prepare("SELECT body FROM launch_inputs WHERE execution=?").pluck().get(id) as string | undefined;
      if (input !== undefined) row.args = input;
    }
    const { temporary, ...record } = row;
    const args = ExecutionStartSchema.parse(JSON.parse(row.args));
    restoreFiles(this.directory, id, args.images);
    return { ...record, args, ...(temporary ? { ephemeral: true } : {}),
      ...(selected ? { skills: SelectedSkillsSchema.parse(JSON.parse(selected.body)) } : {}) };
  }
  latest(taskId: string, includeInput = true): ExecutionRecord | undefined {
    const row = this.db.prepare("SELECT id FROM executions WHERE taskId=? ORDER BY rowid DESC LIMIT 1").get(taskId) as { id: string } | undefined;
    return row && this.get(row.id, includeInput);
  }
  list(): ExecutionRecord[] {
    return (this.db.prepare("SELECT id FROM executions ORDER BY rowid").all() as { id: string }[]).map(({ id }) => this.get(id));
  }
  prepareLaunches(limit: number) {
    return this.request<{ ready: string[]; pending: boolean }>({ op: "launches", limit });
  }
  pendingLaunches(): ExecutionRecord[] {
    return (this.db.prepare("SELECT id FROM executions WHERE state='starting' AND pid IS NULL ORDER BY rowid").all() as { id: string }[])
      .map(({ id }) => this.get(id, false));
  }
  private ensureLaunchInputs() {
    // Reopening an older database for observation must not require a schema write.
    this.db.exec("CREATE TABLE IF NOT EXISTS launch_inputs (execution TEXT PRIMARY KEY, body TEXT NOT NULL)");
  }
  reserve(input: ExecutionStart, release: string, node: string, skills?: SkillSelection[], executionId?: string, ephemeral = false): ExecutionRecord {
    const files = prepareFiles(input.images);
    const args = ExecutionStartSchema.parse(input.images ? { ...input, images: files.stored } : input);
    if (ephemeral && (args.agent !== "codex" || args.resumeId || args.operation)) throw new Error("Temporary execution requires a fresh Codex turn");
    const selected = SelectedSkillsSchema.parse(skills);
    const body = JSON.stringify(args);
    // The cursor and admission state change before the worker claims the turn.
    // Keep file bodies out of those SQLite row rewrites from the first event.
    const compact = args.images?.some(image => image.file) ? descriptor(args) : undefined;
    const id = executionId === undefined ? randomUUID() : ExecutionIdSchema.parse(executionId);
    // Publish before BEGIN IMMEDIATE. Never link caller data into an existing
    // execution on conflicting ID reuse. Recheck ownership under the lock.
    const liveTask = this.db.prepare("SELECT id FROM executions WHERE taskId=? AND state IN ('queued','starting','running')").pluck();
    const published = compact && !liveTask.get(args.taskId) && !this.db.prepare("SELECT 1 FROM executions WHERE id=?").get(id);
    if (published) files.publish(this.directory, id);
    const ownerKey = this.ownerKey(args, args.resumeId ?? id);
    if (this.native) return this.get(this.request<string>({ op: "reserve", id, explicit: executionId !== undefined, taskId: args.taskId,
      messageId: args.messageId, release, node, body, compact, published: !!published, skills: JSON.stringify(selected),
      ephemeral, ownerKey, now: Date.now() }));
    const reserved = this.db.transaction(() => {
      const live = liveTask.get(args.taskId) as string | undefined;
      if (live) {
        const existing = this.get(live);
        if (existing.args.images) existing.args.images = prepareFiles(existing.args.images).stored;
        if (!!existing.ephemeral === ephemeral && (!executionId || existing.id === executionId) && args.messageId && existing.args.messageId === args.messageId && JSON.stringify(existing.args) === body && JSON.stringify(existing.skills) === JSON.stringify(selected)) return existing.id;
        throw new Error("An execution already owns this task");
      }

      if (compact && !published) throw new Error("Execution changed during file reservation");
      this.db.prepare("INSERT INTO executions(id,taskId,protocol,release,node,args,state,ownerKey,createdAt) VALUES (?,?,?,?,?,?,'queued',?,?)")
        .run(id, args.taskId, EXECUTION_PROTOCOL, release, node, compact ?? body, ownerKey, Date.now());
      if (compact) {
        this.ensureLaunchInputs();
        this.db.prepare("INSERT INTO launch_inputs VALUES (?,?)").run(id, body);
      }
      // Keep optional inputs outside the strict v1 argument object. Older web
      // packages can still read retained executions during a rollback.
      if (ephemeral) this.db.prepare("INSERT INTO ephemeral_executions VALUES (?)").run(id);
      if (selected !== undefined) this.db.prepare("INSERT INTO skill_inputs VALUES (?,?)").run(id, JSON.stringify(selected));
      this.append(id, { taskId: args.taskId, kind: "status", payload: { subtype: "execution_queued" } });
      return id;
    }).immediate();
    return this.get(reserved);
  }
  setCapacity(capacity: number) {
    if (!Number.isSafeInteger(capacity) || capacity < 1) throw new Error("Invalid execution capacity");
    if (this.native) return this.request<void>({ op: "capacity", limit: capacity });
    if (this.db.prepare("SELECT 1 FROM admission_settings WHERE id=1 AND capacity=?").get(capacity)) return;
    this.db.prepare("INSERT INTO admission_settings VALUES (1,?) ON CONFLICT(id) DO UPDATE SET capacity=excluded.capacity").run(capacity);
  }
  admit(limit: number): ExecutionRecord[] {
    return this.admitQueued(limit).map(({ id }) => this.get(id));
  }
  admitQueued(limit: number) {
    if (this.native) return this.request<string[]>({ op: "admit", limit }).map(id => ({ id }));
    // Reconciliation is frequent; an empty queue must not contend with output writes.
    if (!this.db.prepare("SELECT 1 FROM executions WHERE state='queued' LIMIT 1").get()) return [];
    return this.db.transaction(() => {
      const settings = this.db.prepare("SELECT capacity FROM admission_settings WHERE id=1").get() as { capacity: number } | undefined;
      limit = settings?.capacity ?? limit;
      const { count } = this.db.prepare("SELECT count(*) AS count FROM executions WHERE state IN ('starting','running')").get() as { count: number };
      const rows = this.db.prepare("SELECT id FROM executions WHERE state='queued' ORDER BY rowid LIMIT ?").all(Math.max(0, limit - count)) as { id: string }[];
      for (const { id } of rows) this.db.prepare("UPDATE executions SET state='starting' WHERE id=?").run(id);
      return rows;
    }).immediate();
  }
  ownerKey(args: ExecutionStart, sessionId: string) {
    return createHash("sha256").update(JSON.stringify([args.agent, args.providerHome ?? "", sessionId])).digest("hex");
  }
  bindSession(id: string, sessionId: string): void {
    const row = this.get(id, false);
    const ownerKey = this.ownerKey(row.args, sessionId);
    this.db.prepare("UPDATE executions SET ownerKey=? WHERE id=? AND state='running'").run(ownerKey, id);
  }
  claim(id: string, input = this.get(id).args): boolean {
    const identity = processIdentity(process.pid);
    if (!identity) throw new Error("Cannot establish execution host identity");
    const compact = input.images?.length || input.prompt.length > 64 * 1024 ? descriptor(input) : undefined;
    if (this.native) return this.request<boolean>({ op: "claim", id, pid: process.pid, identity, compact });
    return this.db.transaction(() => {
      if (compact) {
        // Older reservations and inline media still have the full v1 input.
        // A file reservation already has its immutable input, even on retry.
        this.ensureLaunchInputs();
        this.db.prepare(`INSERT INTO launch_inputs SELECT id,args FROM executions
          WHERE id=? AND state='starting' AND pid IS NULL
          AND NOT EXISTS (SELECT 1 FROM launch_inputs WHERE execution=executions.id)`).run(id);
      }
      const claimed = this.db.prepare(`UPDATE executions SET state='running',pid=?,identity=?,args=coalesce(?,args)
        WHERE id=? AND state='starting' AND pid IS NULL`)
        .run(process.pid, identity, compact ?? null, id).changes === 1;
      if (claimed) {
        // Only the pinned host can advertise command decoding support. A
        // newly installed API may still be talking to an older running host.
        this.db.exec("CREATE TABLE IF NOT EXISTS file_input_hosts (execution TEXT PRIMARY KEY)");
        this.db.prepare("INSERT INTO file_input_hosts VALUES (?)").run(id);
      }
      return claimed;
    }).immediate();
  }
  recordPinkyBackground(taskId: string, runId: string, message: string) {
    if (this.native) return this.request<{ recorded: true }>({ op: "background", taskId, id: runId, body: message });
    return this.db.transaction(() => {
      const run = this.get(runId, false);
      if (run.taskId !== taskId || run.args.pinkyTool?.runId !== runId || run.state !== "running")
        throw new Error("This Pinky execution is no longer active.");
      this.db.exec("CREATE TABLE IF NOT EXISTS pinky_background_receipts (execution TEXT PRIMARY KEY)");
      if (this.db.prepare("INSERT OR IGNORE INTO pinky_background_receipts VALUES (?)").run(runId).changes)
        this.append(runId, { taskId, kind: "status", payload: { subtype: "pinky_background", runId, message } });
      return { recorded: true };
    }).immediate();
  }
  append(id: string, event: RawEvent): number {
    if (this.native && !this.db.inTransaction) return this.publish(id, [event]);
    const body = JSON.stringify(event);
    return this.db.transaction(() => {
      const seq = this.db.prepare("UPDATE executions SET lastSeq=lastSeq+1 WHERE id=? RETURNING lastSeq").pluck().get(id) as number | undefined;
      if (seq === undefined) throw new Error("Execution not found");
      this.db.prepare("INSERT INTO events VALUES (?,?,?)").run(id, seq, body);
      if (event.kind === "question") this.db.prepare("UPDATE executions SET question=? WHERE id=?").run(JSON.stringify(event.payload), id);
      if (event.kind === "status" && (event.payload as { subtype?: string }).subtype === "input_resolved") {
        this.clearQuestion(id, (event.payload as { requestId: string }).requestId);
      }
      return seq;
    }).immediate();
  }
  // Keep sequence numbers and decision receipts intact. Only the coordinator
  // can retire a settled worker's text after the result commit.
  eraseWorkerOutput(id: string, job: string) {
    const taskId = "pinky-worker-" + job;
    if (this.native) return this.request<boolean>({ op: "eraseWorkerOutput", id, taskId });
    return this.db.transaction(() => {
      const row = this.db.prepare("SELECT state,taskId FROM executions WHERE id=?").get(id) as
        { state: string; taskId: string } | undefined;
      if (!row) return true;
      if (row.taskId !== taskId || !["finished", "lost"].includes(row.state)) return false;
      this.db.prepare(`UPDATE events SET body=json_set(body,'$.payload.text','')
        WHERE execution=? AND json_extract(body,'$.kind')='assistant_text'`).run(id);
      this.db.prepare(`UPDATE events SET body=json_remove(body,'$.payload.result')
        WHERE execution=? AND json_extract(body,'$.kind')='result'`).run(id);
      return true;
    }).immediate();
  }
  events(id: string, after: number): { seq: number; event: RawEvent }[] {
    return (this.db.prepare("SELECT seq,body FROM events WHERE execution=? AND seq>? ORDER BY seq LIMIT 256").all(id, after) as { seq: number; body: string }[])
      .map(({ seq, body }) => ({ seq, event: JSON.parse(body) as RawEvent }));
  }
  cancelBeforeStart(id: string): boolean {
    const cancelled = this.native ? this.request<boolean>({ op: "cancel", id }) : this.db.transaction(() => {
      const row = this.progress(id);
      if (!["queued", "starting"].includes(row.state) || row.pid !== null) return false;
      this.append(id, { taskId: row.taskId, kind: "status", payload: { subtype: "process_exit", code: -1 } });
      this.finish(id);
      return true;
    }).immediate();
    if (cancelled && !this.db.inTransaction) releaseFiles(this.directory, id);
    return cancelled;
  }
  finish(id: string, lost = false) {
    if (this.native) this.request({ op: "finish", id, lost });
    else this.db.transaction(() => {
      this.db.prepare("UPDATE executions SET state=?,question=NULL WHERE id=?").run(lost ? "lost" : "finished", id);
      this.db.prepare("UPDATE commands SET result='unknown' WHERE execution=? AND result='accepted'").run(id);
    }).immediate();
    if (!this.db.inTransaction) releaseFiles(this.directory, id);
  }
  enqueue(execution: string, id: string, input: ExecutionCommand): ExecutionCommandResult {
    const files = "images" in input && input.images?.some(image => image.file)
      && this.db.prepare("SELECT 1 FROM sqlite_schema WHERE name='file_input_hosts'").get()
      && this.db.prepare("SELECT 1 FROM file_input_hosts WHERE execution=?").get(execution)
      ? prepareFiles(input.images) : undefined;
    const body = JSON.stringify(ExecutionCommandSchema.parse(files ? { ...input, images: files.stored } : input));
    if (files && !this.command(execution, id)) {
      if (this.progress(execution).state !== "running") return "rejected";
      files.publish(this.directory, execution);
    }
    const result = this.native ? this.request<ExecutionCommandResult>({ op: "enqueue", id: execution, commandId: id, body })
      : this.db.transaction(() => {
      const prior = this.command(execution, id);
      if (prior) {
        if (files && "images" in prior.body) prior.body.images = prepareFiles(prior.body.images).stored;
        if (JSON.stringify(prior.body) !== body) throw new Error("Command identity was reused with different content");
        return prior.result;
      }
      const row = this.progress(execution);
      if (row.state !== "running") return "rejected";
      if (input.kind === "approve" && row.taskId.startsWith("pinky-worker-")) {
        if (!input.requestId || this.db.prepare(`SELECT 1 FROM commands WHERE execution=?
          AND json_extract(body,'$.kind')='approve' AND json_extract(body,'$.requestId')=?
          AND result!='rejected' LIMIT 1`).get(execution, input.requestId)) return "rejected";
      }
      if (input.kind === "answer") {
        const question = row.question ? JSON.parse(row.question) as { requestId: string } : undefined;
        if (question?.requestId !== input.answer.requestId) {
          // Independent worker tools can ask concurrently. Check the retained
          // stream for the older question, including provider withdrawals.
          if (!row.taskId.startsWith("pinky-worker-")) return "rejected";
          const latest = this.db.prepare(`SELECT json_extract(body,'$.kind') FROM events WHERE execution=?
            AND json_extract(body,'$.payload.requestId')=? AND (json_extract(body,'$.kind')='question'
            OR json_extract(body,'$.payload.subtype') IN ('answer','input_resolved')) ORDER BY seq DESC LIMIT 1`)
            .pluck().get(execution, input.answer.requestId);
          if (latest !== "question") return "rejected";
        }
        // Keep the question until delivery. An uncertain earlier write must
        // never be resent; a definite rejection permits an explicit new attempt.
        const pending = this.db.prepare(`SELECT 1 FROM commands WHERE execution=?
          AND json_extract(body,'$.kind')='answer' AND json_extract(body,'$.answer.requestId')=?
          AND result!='rejected' LIMIT 1`).get(execution, input.answer.requestId);
        if (pending) return "rejected";
      }
      this.db.prepare("INSERT INTO commands(execution,id,body,result) VALUES (?,?,?,'accepted')").run(execution, id, body);
      return "accepted";
    }).immediate();
    if (files && result === "rejected" && ["finished", "lost"].includes(this.progress(execution).state)) releaseFiles(this.directory, execution);
    if (result === "accepted") notifyExecutionCommands(this.directory, execution);
    return result;
  }
  command(execution: string, id: string): CommandRecord | undefined {
    const row = this.db.prepare("SELECT * FROM commands WHERE execution=? AND id=?").get(execution, id) as (Omit<CommandRecord, "body"> & { body: string }) | undefined;
    if (!row) return;
    const body = ExecutionCommandSchema.parse(JSON.parse(row.body));
    if ("images" in body) restoreFiles(this.directory, execution, body.images);
    return { ...row, body };
  }
  pending(id: string): CommandRecord[] {
    if (this.native) return this.request<string[]>({ op: "pending", id }).map(key => this.command(id, key)!);
    // Read first, then recheck under the write lock before claiming. The first
    // read is only a hint and must never authorize delivery on its own.
    if (!this.db.prepare("SELECT 1 FROM commands WHERE execution=? AND result='accepted' AND claimed=0 LIMIT 1").get(id)) return [];
    return this.db.transaction(() => {
      const rows = this.db.prepare("SELECT id FROM commands WHERE execution=? AND result='accepted' AND claimed=0 ORDER BY rowid").all(id) as { id: string }[];
      for (const row of rows) this.db.prepare("UPDATE commands SET claimed=1 WHERE execution=? AND id=?").run(id, row.id);
      return rows.map((row) => this.command(id, row.id)!);
    }).immediate();
  }
  settle(execution: string, id: string, result: ExecutionCommandResult) {
    if (this.native) { this.request({ op: "settle", id: execution, commandId: id, result }); return; }
    this.db.transaction(() => {
      const command = this.command(execution, id);
      if (!command || command.result !== "accepted") return;
      this.db.prepare("UPDATE commands SET result=? WHERE execution=? AND id=?").run(result, execution, id);
      if (command.body.kind === "approve" && result === "delivered") {
        const { taskId } = this.progress(execution);
        if (taskId.startsWith("pinky-worker-")) this.append(execution, { taskId, kind: "status",
          payload: { subtype: "approval_resolved", requestId: command.body.requestId } });
      }
      if (command.body.kind === "answer" && result === "delivered") {
        const { answer } = command.body;
        this.clearQuestion(execution, answer.requestId);
        this.append(execution, { taskId: this.progress(execution).taskId, kind: "status",
          payload: { subtype: "answer", ...answer } });
      }
    }).immediate();
  }
  private clearQuestion(execution: string, requestId: string) {
    this.db.prepare("UPDATE executions SET question=NULL WHERE id=? AND json_extract(question,'$.requestId')=?")
      .run(execution, requestId);
  }
}
