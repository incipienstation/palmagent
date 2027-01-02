import type { PinkyThreadStore } from "../../application/ports/outbound/persistence.js";
import type { TaskRecordSource } from "../../application/ports/outbound/record-source.js";
import type { TaskEventBatches, BatchProjection, ImportChange, ImportMarker, SessionImport, ProviderLine } from "../../application/ports/outbound/event-batches.js";
import { createHash } from "node:crypto";
import { replyOutputs } from "./reply-preview-paths.js";
import { ConversationHistory } from "./conversation-history.js";
import { projectContextUsage } from "./context-usage.js";
import { projectConfirmedPrs } from "../../domain/pr-projection.js";
import Database from "better-sqlite3";
import { initializeCompactHistory } from "./compact-history.js";
import { initializeUsageRevision } from "./usage-revision.js";
import { PrEvidence, type PrEvidenceState } from "./pr-evidence.js";
import type { AgentEvent, AgentKind, AgentUsage, Permission, PermissionRequest, PinkyLanguage, PinkyReminder, PinkyReplyTarget, PrRef, PushSubscriptionJson, QuestionRequest, TaskState, TaskStatus } from "@palmagent/shared";
import { visibleWorkerText, isPinkyThreadId, legacyPinkyCaption, type PinkyMessageMatch, type TranscriptRow, deferActivityEventDetails, HISTORY_PAGE_EVENTS, makePrRef, readPinkyReply } from "@palmagent/shared";
import type { AttachmentRecord, EventRow, MessageState } from "../../domain/models.js";

type TaskRow = {
  id: string; repo_id: string; agent: string; title: string | null; provider_title: string | null; prompt: string; pinned_at: number | null;
  status: string; interrupted: number; session_id: string | null; branch: string | null;
  worktree_path: string | null; permission: string; model: string | null; effort: string | null;
  session_control: string | null;
  origin?: string | null;
  skills_json: string | null;
  context_usage_json?: string | null;
  pr_url: string | null; pr_urls: string | null; pending_input: string | null; pending_approval: string | null;
  created_at: number; updated_at: number; last_activity_at: number;
};

type EventJoinRow = {
  id: number; seq: number; task_id: string; kind: string; payload_json: string; ts: number;
  agent: string; session_id: string | null;
};

function parsePrs(r: TaskRow): PrRef[] | undefined {
  if (r.pr_urls) {
    try {
      const prs = JSON.parse(r.pr_urls) as PrRef[];
      if (Array.isArray(prs) && prs.length) return prs;
    } catch {
      /* fall through to legacy */
    }
  }
  if (r.pr_url) {
    const ref = makePrRef(r.pr_url);
    if (ref) return [ref];
  }
  return undefined;
}

function rowToTask(r: TaskRow): TaskState {
  return {
    taskId: r.id,
    contextUsage: r.context_usage_json ? JSON.parse(r.context_usage_json) : undefined,
    origin: r.origin === "pinky" ? "pinky" : undefined,
    pinnedAt: r.pinned_at ?? undefined,
    repoId: r.repo_id,
    agent: r.agent as AgentKind,
    title: r.title ?? undefined,
    providerTitle: r.provider_title ?? undefined,
    prompt: r.prompt,
    status: r.status as TaskStatus,
    interrupted: r.interrupted === 1,
    sessionId: r.session_id ?? undefined,
    sessionControl: r.session_control ? JSON.parse(r.session_control) : undefined,
    skills: r.skills_json ? JSON.parse(r.skills_json) : undefined,
    branch: r.branch ?? undefined,
    worktreePath: r.worktree_path ?? undefined,
    permission: r.permission as Permission,
    model: r.model ?? undefined,
    effort: r.effort ?? undefined,
    prs: parsePrs(r),
    prUrl: r.pr_url ?? undefined,
    pendingInput: r.pending_input ? (JSON.parse(r.pending_input) as QuestionRequest) : undefined,
    pendingApproval: r.pending_approval ? (JSON.parse(r.pending_approval) as PermissionRequest) : undefined,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    lastActivityAt: r.last_activity_at,
  };
}

export function taskToRow(t: TaskState) {
  return {
    id: t.taskId,
    origin: t.origin ?? null,
    pinned_at: t.pinnedAt ?? null,
    repo_id: t.repoId,
    agent: t.agent,
    title: t.title ?? null,
    provider_title: t.providerTitle ?? null,
    prompt: t.prompt,
    status: t.status,
    interrupted: t.interrupted ? 1 : 0,
    session_id: t.sessionId ?? null,
    session_control: t.sessionControl ? JSON.stringify(t.sessionControl) : null,
    skills_json: t.skills?.length ? JSON.stringify(t.skills) : null,
    branch: t.branch ?? null,
    worktree_path: t.worktreePath ?? null,
    permission: t.permission,
    model: t.model ?? null,
    effort: t.effort ?? null,
    pr_url: t.prs?.[0]?.url ?? t.prUrl ?? null,
    pr_urls: t.prs && t.prs.length ? JSON.stringify(t.prs) : null,
    pending_input: t.pendingInput ? JSON.stringify(t.pendingInput) : null,
    pending_approval: t.pendingApproval ? JSON.stringify(t.pendingApproval) : null,
    created_at: t.createdAt,
    updated_at: t.updatedAt,
    last_activity_at: t.lastActivityAt,
  };
}

function rowToEvent(r: EventJoinRow): EventRow {
  return {
    id: r.id,
    seq: r.seq,
    event: {
      taskId: r.task_id,
      agent: r.agent as AgentKind,
      kind: r.kind as AgentEvent["kind"],
      sessionId: r.session_id ?? undefined,
      payload: JSON.parse(r.payload_json),
      ts: r.ts,
    },
  };
}

export class SqliteTasks {
private readonly conversation: ConversationHistory;
private eventWriter?: TaskEventBatches;
private pinky?: PinkyThreadStore;
selectEventWriter(writer: TaskEventBatches & { records: TaskRecordSource; pinky: PinkyThreadStore }) {
    this.pinky = writer.pinky;
    this.eventWriter = writer;
    this.conversation.recordSource = writer.records;
  }
private insertEventStmt: Database.Statement;
private getSeqStmt: Database.Statement;
private usageRevisionStmt: Database.Statement;
private usageCache?: { revision: number; value: AgentUsage[] };
constructor(private readonly db: Database.Database) {
 initializeCompactHistory(db);
 initializeUsageRevision(db);
 this.initializeContextUsage();
 this.initializePrEvidence();
 this.conversation = new ConversationHistory(db);
 this.insertEventStmt = db.prepare(`INSERT INTO events (task_id, seq, kind, payload_json, ts) VALUES (?, (SELECT COALESCE(MAX(seq),0)+1 FROM events WHERE task_id = ?), ?, ?, ?)`);
 this.getSeqStmt = db.prepare("SELECT seq FROM events WHERE id = ?");
 this.usageRevisionStmt = db.prepare("SELECT revision FROM task_usage_revision WHERE id = 1");
}
private initializeContextUsage(): void {
    this.db.exec(`CREATE TABLE IF NOT EXISTS task_context_usage (
      task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
      context_usage_json TEXT
    )`);
    const tasks = this.db.prepare(`SELECT t.id, t.agent FROM tasks t LEFT JOIN task_context_usage c ON c.task_id = t.id
      WHERE c.task_id IS NULL`).all() as { id: string; agent: AgentKind }[];
    for (const task of tasks) this.db.transaction(() => {
      let usage: TaskState["contextUsage"];
      const rows = this.db.prepare(`SELECT payload_json, ts FROM events WHERE task_id = ? AND kind = 'status' ORDER BY seq`).iterate(task.id);
      for (const row of rows as Iterable<{ payload_json: string; ts: number }>) {
        usage = projectContextUsage(usage, { taskId: task.id, agent: task.agent, kind: "status", payload: JSON.parse(row.payload_json), ts: row.ts });
      }
      this.writeContextUsage(task.id, usage);
    })();
  }

private writeContextUsage(taskId: string, usage: TaskState["contextUsage"]): void {
    this.db.prepare(`INSERT INTO task_context_usage (task_id, context_usage_json) VALUES (?, ?)
      ON CONFLICT(task_id) DO UPDATE SET context_usage_json = excluded.context_usage_json`)
      .run(taskId, usage ? JSON.stringify(usage) : null);
  }

private contextChange(taskId: string, events: AgentEvent[], reset = false): BatchProjection["context"] {
    if (!events.some(event => event.kind === "status")) return;
    const previous = reset ? undefined : this.getTask(taskId)?.contextUsage;
    const next = events.reduce(projectContextUsage, previous);
    if (next !== previous) return { body: next ? JSON.stringify(next) : null };
  }

private initializePrEvidence(): void {
    this.db.exec(`CREATE TABLE IF NOT EXISTS task_pr_evidence (
      task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
      state_json TEXT NOT NULL
    )`);
    const tasks = this.db.prepare(`SELECT t.* FROM tasks t LEFT JOIN task_pr_evidence p ON p.task_id = t.id
      WHERE p.task_id IS NULL`).all() as TaskRow[];
    for (const task of tasks) this.db.transaction(() => {
      const tracker = new PrEvidence();
      const previous = parsePrs(task) ?? [];
      const confirmed = new Set<string>();
      const rows = this.db.prepare(`SELECT kind, payload_json FROM events WHERE task_id = ? ORDER BY seq`).iterate(task.id);
      for (const row of rows as Iterable<{ kind: AgentEvent["kind"]; payload_json: string }>) {
        for (const url of tracker.accept({ kind: row.kind, payload: JSON.parse(row.payload_json), agent: task.agent as AgentKind })) {
          confirmed.add(url);
        }
      }
      this.writePrEvidence(task.id, tracker, projectConfirmedPrs(previous, confirmed, true));
    })();
  }

private writePrEvidence(taskId: string, tracker: PrEvidence, prs: PrRef[], now?: number): void {
    this.db.prepare(`INSERT INTO task_pr_evidence (task_id, state_json) VALUES (?, ?)
      ON CONFLICT(task_id) DO UPDATE SET state_json = excluded.state_json`)
      .run(taskId, JSON.stringify(tracker.snapshot()));
    this.db.prepare("UPDATE tasks SET pr_urls = ?, pr_url = ?, updated_at = COALESCE(?, updated_at) WHERE id = ?")
      .run(JSON.stringify(prs), prs[0]?.url ?? null, now ?? null, taskId);
  }

private prChange(taskId: string, events: AgentEvent[]): BatchProjection["prs"] {
    const row = this.db.prepare("SELECT state_json FROM task_pr_evidence WHERE task_id = ?").get(taskId) as { state_json: string } | undefined;
    const tracker = new PrEvidence(row ? JSON.parse(row.state_json) as PrEvidenceState : undefined);
    const urls = events.flatMap(event => tracker.accept(event));
    const evidence = JSON.stringify(tracker.snapshot());
    if (row && !urls.length && row.state_json === evidence) return;
    const previous = this.getTask(taskId)?.prs ?? [];
    const prs = projectConfirmedPrs(previous, urls);
    return { evidence, body: JSON.stringify(prs), first: prs[0]?.url, updatedAt: prs.length > previous.length ? Date.now() : undefined };
  }

private projectMetadata(taskId: string, events: AgentEvent[]) {
    const prs = this.prChange(taskId, events);
    if (prs) {
      this.db.prepare("INSERT INTO task_pr_evidence VALUES (?,?) ON CONFLICT(task_id) DO UPDATE SET state_json=excluded.state_json").run(taskId, prs.evidence);
      this.db.prepare("UPDATE tasks SET pr_urls=?,pr_url=?,updated_at=coalesce(?,updated_at) WHERE id=?").run(prs.body, prs.first ?? null, prs.updatedAt ?? null, taskId);
    }
    const context = this.contextChange(taskId, events);
    if (context) this.db.prepare("INSERT INTO task_context_usage VALUES (?,?) ON CONFLICT(task_id) DO UPDATE SET context_usage_json=excluded.context_usage_json").run(taskId, context.body);
  }

get isOpen() { return this.db.open; }

readMessageState(id: string): MessageState | undefined {
    const row = this.db.prepare("SELECT state FROM task_message_state WHERE task_id = ?").get(id) as { state: string } | undefined;
    return row ? JSON.parse(row.state) : undefined;
  }

*listMessageStates(): IterableIterator<[string, MessageState]> {
    const rows = this.db.prepare("SELECT task_id, state FROM task_message_state").iterate() as Iterable<{ task_id: string; state: string }>;
    for (const row of rows) yield [row.task_id, JSON.parse(row.state)];
  }

readyMessageTaskIds(): string[] {
    return (this.db.prepare("SELECT task_id FROM ready_message_queues ORDER BY task_id").all() as { task_id: string }[]).map(r => r.task_id);
  }

messageTaskIds(): string[] {
    return (this.db.prepare("SELECT task_id FROM task_message_state").all() as { task_id: string }[]).map(r => r.task_id);
  }

writeMessageState(id: string, state: MessageState) {
    this.db.transaction(() => {
      this.db.prepare("INSERT INTO task_message_state (task_id, state) VALUES (?, ?) ON CONFLICT(task_id) DO UPDATE SET state = excluded.state").run(id, JSON.stringify(state));
    })();
  }

transaction<T>(work: () => T): T { return this.db.transaction(work).immediate(); }

attachment(taskId: string, id: string): AttachmentRecord | undefined {
    return this.db.prepare("SELECT id, task_id AS taskId, media_type AS mediaType, size, digest, unused_since AS unusedSince, expired_at AS expiredAt FROM attachments WHERE task_id = ? AND id = ?")
      .get(taskId, id) as AttachmentRecord | undefined;
  }

attachmentByDigest(taskId: string, digest: string): AttachmentRecord | undefined {
    return this.db.prepare("SELECT id, task_id AS taskId, media_type AS mediaType, size, digest, unused_since AS unusedSince, expired_at AS expiredAt FROM attachments WHERE task_id = ? AND digest = ?")
      .get(taskId, digest) as AttachmentRecord | undefined;
  }

registerDeliveredImage(taskId: string, path: string, id: string): void {
    this.db.prepare("INSERT INTO delivered_images(task_id, source_path, attachment_id) VALUES(?,?,?) ON CONFLICT DO NOTHING").run(taskId, path, id);
  }

deliveredImageId(taskId: string, path: string): string | undefined {
    return this.db.prepare("SELECT attachment_id FROM delivered_images WHERE task_id=? AND source_path=? ORDER BY id LIMIT 1")
      .pluck().get(taskId, path) as string | undefined;
  }

insertAttachment(record: AttachmentRecord): void {
    this.db.prepare("INSERT INTO attachments (id, task_id, media_type, size, digest) VALUES (?, ?, ?, ?, ?)")
      .run(record.id, record.taskId, record.mediaType, record.size, record.digest);
  }

attachmentIds(): Set<string> {
    return new Set((this.db.prepare("SELECT id FROM attachments").all() as { id: string }[]).map(row => row.id));
  }

attachmentInventory(): (AttachmentRecord & { status: string; updatedAt: number })[] {
    return this.db.prepare(`SELECT a.id, a.task_id AS taskId, a.media_type AS mediaType, a.size, a.digest,
      a.unused_since AS unusedSince, a.expired_at AS expiredAt, t.status, t.updated_at AS updatedAt
      FROM attachments a JOIN tasks t ON t.id = a.task_id`).all() as ReturnType<SqliteTasks["attachmentInventory"]>;
  }

attachmentReferences(taskId: string): { history: Set<string>; pending: Set<string> } {
    const history = new Set<string>(), pending = new Set<string>();
    for (const id of this.db.prepare("SELECT attachment_id FROM delivered_images WHERE task_id=?").pluck().iterate(taskId)) history.add(id as string);
    // Stream only user-message events, not the potentially large assistant transcript.
    const rows = this.db.prepare("SELECT payload_json FROM events WHERE task_id = ? AND kind = 'status'")
      .iterate(taskId) as Iterable<{ payload_json: string }>;
    for (const row of rows) {
      const payload = JSON.parse(row.payload_json);
      for (const ref of payload?.attachments ?? []) {
        history.add(ref.id);
        for (const frame of ref.video?.frames ?? []) history.add(frame.id);
      }
    }
    for (const message of this.readMessageState(taskId)?.messages ?? []) {
      if (!["delivered", "cancelled"].includes(message.status)) {
        for (const ref of message.attachments ?? []) {
          pending.add(ref.id);
          for (const frame of ref.video?.frames ?? []) pending.add(frame.id);
        }
      }
    }
    return { history, pending };
  }

setAttachmentLifecycle(id: string, unusedSince: number | null, expiredAt: number | null): void {
    this.db.prepare("UPDATE attachments SET unused_since = ?, expired_at = ? WHERE id = ?")
      .run(unusedSince, expiredAt, id);
  }

deleteAttachment(id: string): void { this.db.prepare("DELETE FROM attachments WHERE id = ?").run(id); }

rememberedReplyLanguage(): string | undefined {
    if (this.pinky) return this.pinky.rememberedReplyLanguage();
    const value = this.db.prepare("SELECT language FROM pinky_reply_language WHERE id=1").pluck().get() as string | null | undefined;
    return value ?? undefined;
  }

rememberReplyLanguage(language: string | null, ts: number, room: string, key: number): boolean {
    if (this.pinky) return this.pinky.rememberReplyLanguage(language, ts, room, key);
    // A slow turn or replay cannot undo a later correction, including a request to forget.
    return this.db.prepare(`INSERT INTO pinky_reply_language VALUES (1, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET language=excluded.language,source_ts=excluded.source_ts,
        source_room=excluded.source_room,source_key=excluded.source_key
      WHERE (excluded.source_ts, excluded.source_room, excluded.source_key) > (source_ts, source_room, source_key)
         OR ((excluded.source_ts, excluded.source_room, excluded.source_key) = (source_ts, source_room, source_key)
             AND excluded.language IS language)`).run(language, ts, room, key).changes > 0;
  }

getPinkyLanguage(): PinkyLanguage | undefined {
    if (this.pinky) return this.pinky.getPinkyLanguage();
    const row = this.db.prepare("SELECT language FROM pinky_preferences WHERE id=1").get() as { language: PinkyLanguage } | undefined;
    return row?.language;
  }

setPinkyLanguage(language: PinkyLanguage, onlyIfUnset: boolean): void {
    if (this.pinky) return this.pinky.setPinkyLanguage(language, onlyIfUnset);
    const onConflict = onlyIfUnset ? "DO NOTHING" : "DO UPDATE SET language=excluded.language";
    this.db.prepare(`INSERT INTO pinky_preferences (id, language) VALUES (1, ?) ON CONFLICT(id) ${onConflict}`).run(language);
  }

savePinkyBinding(task: TaskState, expectedAccount: string): void {
    if (this.pinky) return this.pinky.savePinkyBinding(task, expectedAccount);
    this.db.transaction(() => {
      this.db.prepare(`UPDATE tasks SET agent=?, session_control=?, session_id=NULL, last_raw_seq=0,
        model=?, effort=?, permission=?, updated_at=? WHERE id=? AND origin='pinky'`)
        .run(task.agent, JSON.stringify(task.sessionControl), task.model ?? null, task.effort ?? null,
          task.permission, task.updatedAt, task.taskId);
      this.writeContextUsage(task.taskId, undefined);
    })();
  }

pinkyReminderState(id: string): Pick<TaskState, "pinkyReminderAt" | "pinkyReminders"> {
    if (this.pinky) return this.pinky.pinkyReminderState(id);
    const rows = this.db.prepare(`SELECT due_at AS at, reply_json, reminder_text FROM pinky_active_reminders
      WHERE task_id=? ORDER BY due_at, source_key`).all(id) as { at: number; reply_json: string | null; reminder_text: string | null }[];
    const reminders: PinkyReminder[] = rows.map(({ at, reply_json, reminder_text }) => ({ at,
      ...(reply_json && { replyTo: JSON.parse(reply_json) as PinkyReplyTarget }), ...(reminder_text && { text: reminder_text }) }));
    return { pinkyReminderAt: reminders.find(r => !r.replyTo)?.at, pinkyReminders: reminders.length ? reminders : undefined };
  }

setPinkyReminder(id: string, at: number | null, endpoint?: string, replyTo?: PinkyReplyTarget, text?: string) {
    if (this.pinky) return this.pinky.setPinkyReminder(id, at, endpoint, replyTo, text);
    if (replyTo) {
      if (at === null) this.db.prepare("DELETE FROM pinky_message_reminders WHERE task_id=? AND source_key=?").run(id, replyTo.key);
      else this.db.prepare(`INSERT INTO pinky_message_reminders(task_id, source_key, reply_json, due_at, endpoint, reminder_text) VALUES (?,?,?,?,?,?)
        ON CONFLICT(task_id, source_key) DO UPDATE SET due_at=excluded.due_at, endpoint=excluded.endpoint,
        reminder_text=COALESCE(excluded.reminder_text, pinky_message_reminders.reminder_text)`)
        .run(id, replyTo.key, JSON.stringify(replyTo), at, endpoint ?? null, text ?? null);
    } else if (at === null) this.db.prepare("DELETE FROM pinky_reminders WHERE task_id=?").run(id);
    else this.db.prepare(`INSERT INTO pinky_reminders(task_id, due_at, endpoint) VALUES (?, ?, ?)
      ON CONFLICT(task_id) DO UPDATE SET due_at=excluded.due_at, endpoint=excluded.endpoint, announced=0`).run(id, at, endpoint ?? null);
  }

nextPinkyReminder(): number | null {
    return this.pinky ? this.pinky.nextPinkyReminder() :
      this.db.prepare("SELECT min(due_at) FROM pinky_active_reminders").pluck().get() as number | null;
  }

duePinkyReminders(now: number) {
    if (this.pinky) return this.pinky.duePinkyReminders(now);
    const rows = this.db.prepare(`SELECT task_id AS id, endpoint, due_at AS at, reply_json, reminder_text
      FROM pinky_active_reminders WHERE due_at<=? ORDER BY due_at, task_id, source_key`).all(now) as
      { id: string; endpoint: string | null; at: number; reply_json: string | null; reminder_text: string | null }[];
    return rows.map(({ reply_json, reminder_text, ...row }) => ({ ...row, text: reminder_text ?? undefined, replyTo: reply_json ? JSON.parse(reply_json) as PinkyReplyTarget : undefined }));
  }

acknowledgePinkyReminder(id: string, at: number, replyToKey?: number) {
    if (this.pinky) return this.pinky.acknowledgePinkyReminder(id, at, replyToKey);
    if (replyToKey !== undefined) return this.db.prepare("DELETE FROM pinky_message_reminders WHERE task_id=? AND source_key=? AND due_at=?")
      .run(id, replyToKey, at).changes > 0;
    return this.db.prepare("UPDATE pinky_reminders SET announced=1 WHERE task_id=? AND due_at=? AND announced=0").run(id, at).changes > 0;
  }

lastMessageImported(id: string, sessionId: string): boolean {
    return !!this.db.prepare(`SELECT s.source_id GLOB ? FROM events e
      LEFT JOIN session_event_sources s ON s.event_id=e.id
      WHERE e.task_id=? AND (e.kind IN ('assistant_text','result','question','approval_request') OR
      (e.kind='status' AND json_extract(e.payload_json,'$.subtype') IN ('dispatch','followup','steer','turn_started')))
      ORDER BY e.seq DESC LIMIT 1`).pluck().get("transcript/" + sessionId + "/*", id);
  }

lastAssistantMessageId(id: string): string | undefined {
    // Never fall back to an older reply across a later prompt or an unidentified reply.
    const row = this.db.prepare(`SELECT CASE WHEN kind='assistant_text' THEN json_extract(payload_json,'$.messageId') END AS id
      FROM events WHERE task_id=? AND (kind='assistant_text' OR
        (kind='status' AND json_extract(payload_json,'$.subtype') IN ('dispatch','followup','steer')))
      ORDER BY seq DESC LIMIT 1`).get(id) as { id: unknown } | undefined;
    return typeof row?.id === "string" ? row.id : undefined;
  }

pinkyMessageKey(id: string, source: string) {
    return this.db.prepare(`SELECT e.seq FROM session_event_sources s JOIN events e ON e.id=s.event_id AND e.task_id=s.task_id
      WHERE s.task_id=? AND s.source_id=? AND e.kind='assistant_text'`).pluck().get(id, source) as number | undefined;
  }

hasSessionImport(id: string, source: string) {
    return !!this.db.prepare(`SELECT 1 FROM session_imports i WHERE task_id=? AND source_id=?
      AND NOT EXISTS (SELECT 1 FROM session_event_sources s WHERE s.task_id=i.task_id
        AND s.source_id=i.source_id AND s.event_id IS NULL)`).get(id, source);
  }

// A prompt ID is job:executionSequence. The reply's own event, rather than
// the prompt's position or the option label, identifies and orders a receipt.
pinkyWorkerAnswers(id: string, runId: string) {
    const prefix = "pinky-response:" + runId + ":";
    const rows = this.db.prepare(`SELECT a.id AS eventId, substr(d.source_id,length('pinky-note:decision:')+1) AS questionId,
      json_extract(q.payload_json,'$.text') AS question,
      json_extract(a.payload_json,'$.text') AS answer,
      coalesce(json_extract(a.payload_json,'$.pinkySelections'),
        json_extract(a.payload_json,'$.pinkyChoice.selected'),'[]') AS selected
      FROM session_event_sources r JOIN events a ON a.id=r.event_id AND a.task_id=r.task_id
      JOIN session_event_sources d ON d.task_id=r.task_id
        AND d.source_id='pinky-note:decision:' || substr(r.source_id,length('pinky-response:')+1)
      JOIN events q ON q.id=d.event_id AND q.task_id=d.task_id
      WHERE r.task_id=? AND r.source_id>=? AND r.source_id<?
        AND a.kind='status' AND q.kind='assistant_text'
        AND json_extract(a.payload_json,'$.messageId')=r.source_id
        AND json_extract(q.payload_json,'$.messageId')=d.source_id
        AND json_extract(a.payload_json,'$.subtype')='followup'
        AND coalesce(json_extract(a.payload_json,'$.pinkyChoice.kind'),'question')='question'
      ORDER BY a.seq, a.id`).all(id, prefix, prefix + "\uffff") as {
        eventId: number; questionId: string; question: string; answer: string; selected: string;
      }[];
    return rows.map(row => ({ ...row, selected: JSON.parse(row.selected) as string[] }));
  }

// Use the visible transcript so result-only answers and streamed replies count the same way.
pinkyBackgroundReply(id: string, runId: string) {
    const source = "pinky-note:working:" + runId;
    if (!this.hasSessionImport(id, source)) return;
    const note = this.db.prepare(`SELECT seq, json_extract(payload_json, '$.replyTo') AS quote FROM events
      WHERE task_id=? AND kind='assistant_text' AND json_valid(payload_json)
      AND json_extract(payload_json, '$.messageId') GLOB 'pinky-note:*'
      AND json_extract(payload_json, '$.messageId')=? LIMIT 1`).get(id, source) as { seq: number; quote: string | null } | undefined;
    if (!note) return;
    const replyTo = note.quote === null ? undefined : readPinkyReply(JSON.parse(note.quote));
    const answer = this.db.prepare(`SELECT 1 FROM conversation_rows WHERE task_id=? AND seq>?
      AND json_extract(body_json, '$.type')='message' AND json_extract(body_json, '$.item.kind')='assistant_text'
      AND coalesce(json_extract(body_json, '$.item.messageId'),'') NOT GLOB 'pinky-note:*'
      AND coalesce(json_extract(body_json, '$.item.phase'),'final')='final'
      AND length(trim(json_extract(body_json, '$.item.text')))>0 LIMIT 1`).get(id, note.seq);
    return { replyTo, answered: !!answer };
  }

registerPinkyToolRequest(id: string, runId: string, key: number, device?: import("@palmagent/shared").PinkyDevice) {
    if (this.pinky) return this.pinky.registerPinkyToolRequest(id, runId, key, device);
    this.db.prepare("DELETE FROM pinky_reminder_requests WHERE task_id=? AND run_id<>?").run(id, runId);
    this.db.prepare("INSERT OR IGNORE INTO pinky_reminder_requests(task_id,run_id,source_key,time_zone,endpoint) VALUES (?,?,?,?,?)")
      .run(id, runId, key, device?.timeZone ?? null, device?.endpoint ?? null);
  }

pinkyRunSourceKey(id: string, runId: string) {
    if (this.pinky) return this.pinky.pinkyRunSourceKey(id, runId);
    return this.db.prepare("SELECT source_key FROM pinky_reminder_requests WHERE task_id=? AND run_id=? ORDER BY source_key LIMIT 1")
      .pluck().get(id, runId) as number | undefined;
  }

pinkyToolRequest(id: string, runId: string, key: number) {
    if (this.pinky) return this.pinky.pinkyToolRequest(id, runId, key);
    return this.db.prepare(`SELECT r.time_zone AS timeZone, r.endpoint, r.scheduled_at AS at, r.topic,
      e.ts AS sourceTs, json_extract(e.payload_json, '$.text') AS sourceText
      FROM pinky_reminder_requests r JOIN events e ON e.task_id=r.task_id AND e.seq=r.source_key
      WHERE r.task_id=? AND r.run_id=? AND r.source_key=? AND e.kind='status'
        AND json_extract(e.payload_json, '$.subtype') IN ('dispatch','followup','steer')`)
      .get(id, runId, key) as import("../../domain/models.js").PinkyToolRequest | undefined;
  }

recordPinkySchedule(id: string, runId: string, key: number, at: number, topic: string) {
    if (this.pinky) return this.pinky.recordPinkySchedule(id, runId, key, at, topic);
    this.db.prepare("UPDATE pinky_reminder_requests SET scheduled_at=?,topic=? WHERE task_id=? AND run_id=? AND source_key=?").run(at, topic, id, runId, key);
  }

pinkyUserMessageKey(id: string, messageId?: string): number | undefined {
    if (this.pinky) return this.pinky.pinkyUserMessageKey(id, messageId);
    const row = this.db.prepare(`SELECT seq FROM events WHERE task_id=? AND kind='status'
      AND json_extract(payload_json,'$.subtype') IN ('dispatch','followup','steer')
      AND (? IS NULL OR json_extract(payload_json,'$.messageId')=?) ORDER BY seq DESC LIMIT 1`)
      .get(id, messageId ?? null, messageId ?? null) as { seq: number } | undefined;
    return row?.seq;
  }

pinkySuggestionReceipts(id: string): { key: string; ts: number }[] {
    const rows = this.db.prepare(`SELECT json_extract(payload_json, '$.messageId') AS note, ts FROM events
      WHERE task_id=? AND kind='assistant_text' AND json_valid(payload_json) AND json_extract(payload_json, '$.messageId') GLOB 'pinky-note:*'
      AND (note GLOB 'pinky-note:awaiting_*' OR note GLOB 'pinky-note:decisions:*'
      OR note GLOB 'pinky-note:merged:*' OR note GLOB 'pinky-note:quiet:*') ORDER BY seq`).all(id) as { note: string; ts: number }[];
    return rows.map(({ note, ts }) => ({ key: note.slice("pinky-note:".length), ts }));
  }

  recentPinkyNotes(id: string, scope: "cooldown" | "suggestions") {
    // Worker updates also delay a review, but only proactive messages belong in its context.
    const filter = scope === "cooldown"
      ? "note != 'pinky-note:welcome' AND note NOT GLOB 'pinky-note:reminder:*'"
      : `note GLOB 'pinky-note:insight:*' OR note GLOB 'pinky-note:decisions:*'
        OR note GLOB 'pinky-note:quiet:*' OR note GLOB 'pinky-note:merged:*' OR note GLOB 'pinky-note:awaiting_*'`;
    return this.db.prepare(`SELECT json_extract(payload_json, '$.messageId') AS note, json_extract(payload_json, '$.text') AS text, ts
      FROM events WHERE task_id=? AND kind='assistant_text' AND json_valid(payload_json)
      AND json_extract(payload_json, '$.messageId') GLOB 'pinky-note:*' AND (${filter})
      ORDER BY seq DESC LIMIT ?`).all(id, scope === "cooldown" ? 1 : 8) as { text: string; ts: number }[];
  }

insertTask(t: TaskState) {
    this.db.prepare(
      `INSERT INTO tasks (id, repo_id, agent, origin, title, provider_title, pinned_at, prompt, status, interrupted, session_id,
         branch, worktree_path, permission, model, effort, pr_url, pr_urls, pending_input, pending_approval, session_control, skills_json, created_at, updated_at, last_activity_at)
       VALUES (@id, @repo_id, @agent, @origin, @title, @provider_title, @pinned_at, @prompt, @status, @interrupted, @session_id,
         @branch, @worktree_path, @permission, @model, @effort, @pr_url, @pr_urls, @pending_input, @pending_approval, @session_control, @skills_json, @created_at, @updated_at, @last_activity_at)`,
    ).run(taskToRow(t));
  }

private readTask(row: TaskRow): TaskState {
    const task = rowToTask(row);
    if (task.origin === "pinky") Object.assign(task, this.pinkyReminderState(task.taskId));
    return task;
  }

getTask(id: string): TaskState | undefined {
    const row = this.db.prepare(`SELECT t.*, c.context_usage_json FROM tasks t LEFT JOIN task_context_usage c ON c.task_id = t.id WHERE t.id = ?`).get(id) as TaskRow | undefined;
    return row && this.readTask(row);
  }

listTasks(status?: TaskStatus): TaskState[] {
    const rows = status
      ? this.db.prepare(`SELECT t.*, c.context_usage_json FROM tasks t LEFT JOIN task_context_usage c ON c.task_id = t.id WHERE status = ? ORDER BY created_at`).all(status)
      : this.db.prepare(`SELECT t.*, c.context_usage_json FROM tasks t LEFT JOIN task_context_usage c ON c.task_id = t.id ORDER BY created_at`).all();
    return (rows as TaskRow[]).map(row => this.readTask(row));
  }

setSessionControl(id: string, control: TaskState["sessionControl"]) {
    this.db.prepare("UPDATE tasks SET session_control = ? WHERE id = ?").run(JSON.stringify(control), id);
  }

setTaskPin(id: string, pinned: boolean, now: number): number | undefined {
    // Keep creation order even when two pins share a millisecond or the clock moves back.
    const row = this.db.prepare(`UPDATE tasks SET pinned_at = CASE WHEN ? THEN
      COALESCE(pinned_at, (SELECT MAX(?, COALESCE(MAX(pinned_at) + 1, ?)) FROM tasks))
      ELSE NULL END, updated_at = ? WHERE id = ? RETURNING pinned_at`)
      .get(pinned ? 1 : 0, now, now, now, id) as { pinned_at: number | null };
    return row.pinned_at ?? undefined;
  }

setTaskPinOrder(pins: { taskId: string; pinnedAt: number }[], now: number) {
    this.db.transaction(() => {
      const update = this.db.prepare("UPDATE tasks SET pinned_at = ?, updated_at = ? WHERE id = ?");
      for (const pin of pins) update.run(pin.pinnedAt, now, pin.taskId);
    })();
  }

setProviderTitle(id: string, title: string | undefined, firstPrompt?: string) {
    this.db.prepare("UPDATE tasks SET provider_title = ?, prompt = COALESCE(?, prompt) WHERE id = ?").run(title ?? null, firstPrompt ?? null, id);
  }

setTaskTitle(id: string, title: string, now: number) {
    this.db.prepare("UPDATE tasks SET title = ?, updated_at = ? WHERE id = ?").run(title, now, id);
  }

// The browser cannot grant file access by inventing a path or message key.
// Synthesized replies need no provider message ID to authorize their own links.
replyPreviewMessage(taskId: string, key: number, path: string, kind: "image" | "html" | "file"): { id?: string } | undefined {
    const row = this.db.prepare(`SELECT json_extract(body_json, '$.item.messageId') AS id,
      json_extract(body_json, '$.item.text') AS text FROM conversation_rows
      WHERE task_id = ? AND seq = ? AND json_extract(body_json, '$.type') = 'message'
        AND json_extract(body_json, '$.item.kind') = 'assistant_text'`).get(taskId, key) as { id?: string; text: string } | undefined;
    return row && replyOutputs(row.text)[kind].has(path) ? { id: row.id ?? undefined } : undefined;
  }

// Use the complete projected message and its original key even when the link spans
// several provider deltas or the visible reply was synthesized from a result.
revisedReplyOutputs(taskId: string, from: number, through: number) {
    const replies = this.db.prepare(`SELECT seq AS key, json_extract(body_json, '$.item.messageId') AS id,
      json_extract(body_json, '$.item.text') AS text FROM conversation_rows
      WHERE task_id = ? AND revision BETWEEN ? AND ? AND (instr(body_json, '[') > 0 OR instr(body_json, '/.palmagent/delivered-images/') > 0)
        AND json_extract(body_json, '$.type') = 'message' AND json_extract(body_json, '$.item.kind') = 'assistant_text'`)
      .all(taskId, from, through) as { key: number; id: string | null; text: string }[];
    return replies.map(({ key, id, text }) => {
      const { image: images, file: files } = replyOutputs(text);
      return { key, id: id ?? undefined, text, images, files };
    });
  }

appendAgentEvents(taskId: string, events: AgentEvent[], rawSeq?: number, provider?: ProviderLine): EventRow[] {
    if (this.eventWriter) {
      if (this.db.inTransaction) throw new Error("Event writes require the native Task transaction");
      return this.nativeBatch(this.eventWriter, taskId, events, rawSeq, undefined, undefined, provider);
    }
    return this.db.transaction(() => {
      const rows = events.map((event) => ({ ...this.insertEvent(taskId, event.kind, event.payload, event.ts), event }));
      this.conversation.update(taskId);
      this.projectMetadata(taskId, events);
      if (rawSeq !== undefined) this.setTaskRawSeq(taskId, rawSeq);
      this.touchTask(taskId, Date.now());
      return rows;
    })();
  }

private nativeBatch(writer: TaskEventBatches, taskId: string, events: AgentEvent[], rawSeq?: number, session?: SessionImport, boundary?: number, provider?: ProviderLine): EventRow[] {
      this.conversation.update(taskId);
      const task = this.getTask(taskId);
      if (!task) throw new Error("Task disappeared before event batch");
      return writer.append(taskId, events, rawSeq, {
        boundary, prs: this.prChange(taskId, events),
        context: this.contextChange(taskId, events, !!provider?.sessionId && provider.sessionId !== task.sessionId),
      }, session, provider);
  }

private planImports(taskId: string, events: AgentEvent[], sourceIds?: string[]) {
    if (sourceIds && sourceIds.length !== events.length) throw new Error("Session event identities must match the event batch");
    const fresh: AgentEvent[] = [], changes: ImportChange[] = [];
    const pending = new Map<string, ImportMarker>();
    const gaps = this.db.prepare(`SELECT text_start AS start,text_end AS end FROM session_event_sources
      WHERE task_id=? AND source_id=? AND event_id IS NULL ORDER BY text_start`);
    const lookup = this.db.prepare("SELECT text_length AS length, text_hash AS hash FROM session_imports WHERE task_id=? AND source_id=?");
    const hash = (value: string) => createHash("sha256").update(value).digest("hex");
    for (const [index, event] of events.entries()) {
      if (!sourceIds) { fresh.push(event); continue; }
      const source = sourceIds[index];
      const previous = pending.get(source) ?? lookup.get(taskId, source) as ImportMarker | undefined;
      let next: ImportMarker;
      if (event.kind !== "assistant_text") {
        if (previous) continue;
        next = { length: null, hash: null };
        fresh.push(event);
      } else {
        const text = event.payload.text, length = previous?.length ?? 0;
        if (previous && text.length < length) continue;
        if (previous && hash(text.slice(0, length)) !== previous.hash) throw new Error("Shared session text changed before its imported prefix");
        // A streamed item can own many rows. Verify the cumulative prefix
        // before filling deleted ranges, retaining every surviving fragment.
        if (previous && !pending.has(source)) {
          for (const fragment of gaps.all(taskId, source) as { start: number; end: number }[]) {
            changes.push({ source, previous, next: previous, fragment });
            fresh.push({ ...event, payload: { ...event.payload, text: text.slice(fragment.start, fragment.end) } });
          }
          pending.set(source, previous);
        }
        if (text.length === length) continue;
        next = { length: text.length, hash: hash(text) };
        fresh.push({ ...event, payload: { ...event.payload, text: text.slice(length) } });
      }
      changes.push({ source, previous, next, fragment: next.length === null ? undefined :
        { start: previous?.length ?? 0, end: next.length } });
      pending.set(source, next);
    }
    return { fresh, changes };
  }

importSessionEvents(task: TaskState, events: AgentEvent[], sourceIds?: string[], supplement?: { events: AgentEvent[]; ids: string[] }): EventRow[] {
    if (this.eventWriter && this.db.inTransaction) throw new Error("Session imports require the native Task transaction");
    if (supplement) {
      // Provider results use a disjoint namespace from transcript records.
      // Keep both projection revisions inside the same cursor transaction.
      if (this.eventWriter) {
        const transcript = this.planImports(task.taskId, events, sourceIds);
        const results = this.planImports(task.taskId, supplement.events, supplement.ids);
        return this.nativeBatch(this.eventWriter, task.taskId, [...transcript.fresh, ...results.fresh], undefined,
          { control: JSON.stringify(task.sessionControl), changes: [...transcript.changes, ...results.changes] }, transcript.fresh.length);
      }
      return this.db.transaction(() => [...this.importSessionEvents(task, events, sourceIds),
        ...this.importSessionEvents(task, supplement.events, supplement.ids)])();
    }
    if (this.eventWriter) {
      const { fresh, changes } = this.planImports(task.taskId, events, sourceIds);
      return this.nativeBatch(this.eventWriter, task.taskId, fresh, undefined, { control: JSON.stringify(task.sessionControl), changes });
    }
    return this.db.transaction(() => {
      const { fresh, changes } = this.planImports(task.taskId, events, sourceIds);
      const save = this.db.prepare(`INSERT INTO session_imports(task_id, source_id, text_length, text_hash) VALUES (?, ?, ?, ?)
        ON CONFLICT(task_id,source_id) DO UPDATE SET text_length=excluded.text_length,text_hash=excluded.text_hash`);
      for (const change of changes) save.run(task.taskId, change.source, change.next.length, change.next.hash);
      const rows = fresh.map((event) => ({ ...this.insertEvent(task.taskId, event.kind, event.payload, event.ts), event }));
      const link = this.db.prepare(`INSERT INTO session_event_sources(event_id,task_id,source_id,text_start,text_end)
        VALUES (?,?,?,?,?) ON CONFLICT(task_id,source_id,text_end) DO UPDATE SET event_id=excluded.event_id
        WHERE event_id IS NULL AND text_start=excluded.text_start`);
      for (const [i, change] of changes.entries()) {
        if (!link.run(rows[i].id, task.taskId, change.source, change.fragment?.start, change.fragment?.end).changes)
          throw new Error("Session fragment changed before commit");
      }
      this.conversation.update(task.taskId);
      this.projectMetadata(task.taskId, fresh);
      this.setSessionControl(task.taskId, task.sessionControl);
      if (fresh.length) this.touchTask(task.taskId, Date.now());
      return rows;
    })();
  }

setTaskStatus(id: string, status: TaskStatus, interrupted: boolean, now: number) {
    this.db.prepare(
      `UPDATE tasks SET status = ?, interrupted = ?, updated_at = ?, pinned_at = CASE WHEN ? = 'archived' THEN NULL ELSE pinned_at END WHERE id = ?`,
    ).run(status, interrupted ? 1 : 0, now, status, id);
  }

setTaskSession(id: string, sessionId: string, now: number) {
    this.db.transaction(() => {
      if (this.getTask(id)?.sessionId !== sessionId) this.writeContextUsage(id, undefined);
      this.db.prepare(`UPDATE tasks SET session_id = ?, updated_at = ? WHERE id = ?`).run(sessionId, now, id);
    })();
  }

setTaskSettings(id: string, model: string | undefined, effort: string | undefined, permission: string, now: number) {
    this.db.transaction(() => {
      const task = this.getTask(id);
      if (task?.model !== model && task?.contextUsage) this.writeContextUsage(id, { ...task.contextUsage, stale: true });
      this.db.prepare(
        `UPDATE tasks SET model = ?, effort = ?, permission = ?, updated_at = ? WHERE id = ?`,
      ).run(model ?? null, effort ?? null, permission, now, id);
    })();
  }

setTaskWorktree(id: string, branch: string, worktreePath: string, now: number) {
    this.db.prepare(
      `UPDATE tasks SET branch = ?, worktree_path = ?, updated_at = ? WHERE id = ?`,
    ).run(branch, worktreePath, now, id);
  }

touchTask(id: string, now: number) {
    this.db.prepare(`UPDATE tasks SET last_activity_at = ? WHERE id = ?`).run(now, id);
  }

setTaskPrs(id: string, prs: PrRef[], now: number) {
    this.db.prepare(`UPDATE tasks SET pr_urls = ?, pr_url = ?, updated_at = ? WHERE id = ?`).run(
      JSON.stringify(prs), prs[0]?.url ?? null, now, id,
    );
  }

setTaskPendingInput(id: string, pending: QuestionRequest | undefined, now: number) {
    this.db.prepare(`UPDATE tasks SET pending_input = ?, updated_at = ? WHERE id = ?`).run(
      pending ? JSON.stringify(pending) : null, now, id,
    );
  }

setTaskPendingApproval(id: string, pending: PermissionRequest | undefined, now: number) {
    this.db.prepare(`UPDATE tasks SET pending_approval = ?, updated_at = ? WHERE id = ?`).run(
      pending ? JSON.stringify(pending) : null, now, id,
    );
  }

setTaskRawSeq(id: string, seq: number) {
    this.db.prepare(`UPDATE tasks SET last_raw_seq = ? WHERE id = ?`).run(seq, id);
  }

getTaskRawSeq(id: string): number {
    const row = this.db.prepare(`SELECT last_raw_seq FROM tasks WHERE id = ?`).get(id) as
      | { last_raw_seq: number }
      | undefined;
    return row?.last_raw_seq ?? 0;
  }

inFlightTaskIds(): string[] {
    return (
      this.db.prepare(
        `SELECT id FROM tasks WHERE status IN ('running','awaiting_approval','awaiting_input','queued')`,
      ).all() as { id: string }[]
    ).map((r) => r.id);
  }

resetInterruptedTasks(ids: string[], now: number): void {
    const reset = this.db.prepare(`UPDATE tasks SET status='idle', interrupted=1, pending_input=NULL, pending_approval=NULL, updated_at=? WHERE id=?`);
    this.db.transaction(() => { for (const id of ids) reset.run(now, id); })();
  }

insertEvent(taskId: string, kind: string, payload: unknown, ts: number): { id: number; seq: number } {
    const info = this.insertEventStmt.run(taskId, taskId, kind, JSON.stringify(payload ?? null), ts);
    const id = Number(info.lastInsertRowid);
    const { seq } = this.getSeqStmt.get(id) as { seq: number };
    return { id, seq };
  }

eventCursor(taskId?: string): number {
    if (taskId && this.conversation.recordSource && !this.db.inTransaction) return this.conversation.recordSource.cursor(taskId);
    const row = taskId
      ? this.db.prepare("SELECT COALESCE(MAX(seq), 0) AS cursor FROM events WHERE task_id = ?").get(taskId)
      : this.db.prepare("SELECT COALESCE(MAX(id), 0) AS cursor FROM events").get();
    return (row as { cursor: number }).cursor;
  }

eventsAfterGlobal(afterId: number, limit = 5000): EventRow[] {
    const rows = this.db.prepare(
      `SELECT e.id, e.seq, e.task_id, e.kind, e.payload_json, e.ts, t.agent, t.session_id
       FROM events e JOIN tasks t ON t.id = e.task_id
       WHERE e.id > ? ORDER BY e.id LIMIT ?`,
    ).all(afterId, limit) as EventJoinRow[];
    return rows.map(rowToEvent);
  }

eventsAfterSeq(taskId: string, afterSeq: number, limit = 5000): EventRow[] {
    const rows = this.db.prepare(
      `SELECT e.id, e.seq, e.task_id, e.kind, e.payload_json, e.ts, t.agent, t.session_id
       FROM events e JOIN tasks t ON t.id = e.task_id
       WHERE e.task_id = ? AND e.seq > ? ORDER BY e.seq LIMIT ?`,
    ).all(taskId, afterSeq, limit) as EventJoinRow[];
    return rows.map(rowToEvent);
  }

conversationSteps(taskId: string, key: number, after?: number) { return this.conversation.steps(taskId, key, after); }
conversationStepDetails(taskId: string, key: number, step: number, after?: number) { return this.conversation.stepDetails(taskId, key, step, after); }
executionRecords(taskId: string, before?: number) { return this.conversation.records(taskId, before); }
executionRecordContent(taskId: string, key: number, version: string, offset: number) { return this.conversation.recordContent(taskId, key, version, offset); }
// Search projected chat text only. Activity, tool arguments, attachment metadata and
// hidden instructions in pre-migration prompts must never enter the search results.
searchPinkyMessages(room: string, query: string, before = Number.MAX_SAFE_INTEGER) {
    this.conversation.update(room);
    const rows = this.db.prepare(`SELECT body_json FROM conversation_rows INDEXED BY conversation_visible
      WHERE task_id=? AND seq<? AND wire_json IS NOT NULL AND json_extract(wire_json,'$.type')='message'
      ORDER BY seq DESC`).pluck().iterate(room, before) as Iterable<string>;
    const matches: PinkyMessageMatch[] = [];
    const term = query.toLowerCase();
    for (const raw of rows) {
      const row = JSON.parse(raw) as TranscriptRow;
      if (row.type !== "message") continue;
      const item = row.item;
      let text: string, ts: number, quote: string | undefined;
      if (item.kind === "assistant_text") {
        if (item.phase === "progress") continue;
        text = visibleWorkerText(item.messageId, item.text);
        ts = item.ts ?? 0;
        quote = item.replyTo?.text;
      } else if (item.kind === "status") {
        const p = item.event.payload as { subtype?: string; text?: string; replyTo?: unknown };
        if (!["dispatch", "followup", "steer"].includes(p?.subtype ?? "") || typeof p.text !== "string") continue;
        text = p.subtype === "dispatch" && !isPinkyThreadId(room) ? legacyPinkyCaption(p.text) : p.text;
        ts = item.event.ts;
        quote = readPinkyReply(p.replyTo)?.text;
      } else continue;
      const index = text.toLowerCase().indexOf(term);
      if (index < 0) continue;
      const start = Math.max(0, index - 100);
      matches.push({ room, key: item.key, ts, role: item.kind === "assistant_text" ? "assistant" : "user",
        text: (start ? "…" : "") + text.slice(start, start + 1200) + (text.length > start + 1200 ? "…" : ""),
        quote: quote?.slice(0, 320) });
      if (matches.length === 20) break;
    }
    return matches;
  }

prepareConversation(taskId: string): void { this.conversation.update(taskId); }
conversationPage(taskId: string, before?: number) { return this.conversation.page(taskId, before); }
conversationChanges(taskId: string, after: number, through?: number, afterKey?: number) { return this.conversation.changes(taskId, after, through, afterKey); }
conversationDetails(taskId: string, key: number, after?: number) { return this.conversation.details(taskId, key, after); }
conversationContent(taskId: string, key: number, version: string, offset: number, member?: number) { return this.conversation.content(taskId, key, version, offset, member); }

historyStart(taskId: string, before: number, limit = HISTORY_PAGE_EVENTS): number {
    if (this.conversation.recordSource) return this.conversation.recordSource.pageStart(taskId, before, limit);
    const edge = this.db.prepare(`SELECT seq, kind FROM events
      WHERE task_id = ? AND seq < ? ORDER BY seq DESC LIMIT 1 OFFSET ?`)
      .get(taskId, before, limit - 1) as { seq: number; kind: string } | undefined;
    if (!edge) return 1;
    if (edge.kind !== "assistant_text") return edge.seq;
    const previous = this.db.prepare(`SELECT seq FROM events
      WHERE task_id = ? AND seq < ? AND kind != 'assistant_text' ORDER BY seq DESC LIMIT 1`)
      .get(taskId, edge.seq) as { seq: number } | undefined;
    return (previous?.seq ?? 0) + 1;
  }

historyPage(taskId: string, before: number, cursor = this.eventCursor(taskId), includeActivityDetails = true): import("@palmagent/shared").TaskHistoryResponse {
    // Compact is the conversation, not a window over raw provider events. A
    // single collapsed Activity can span thousands of those events; paging it
    // would hide earlier messages and keep changing its count while reading.
    const start = includeActivityDetails ? this.historyStart(taskId, before) : 1;
    const source = this.conversation.recordSource;
    const rows = source ? this.historyRows(source, taskId, start, before - 1, !includeActivityDetails) : this.db.prepare(`SELECT e.id, e.seq, e.task_id, e.kind,
      ${includeActivityDetails ? "e.payload_json" : "COALESCE(c.payload_json, e.payload_json)"} AS payload_json, e.ts, t.agent, t.session_id
      FROM events e JOIN tasks t ON t.id = e.task_id
      ${includeActivityDetails ? "" : "LEFT JOIN event_compact_payloads c ON c.event_id = e.id"}
      WHERE e.task_id = ? AND e.seq >= ? AND e.seq < ? ORDER BY e.seq`)
      .iterate(taskId, start, before) as IterableIterator<EventJoinRow>;
    const events: import("@palmagent/shared").TaskHistoryEvent[] = [];
    // Compact reads use the persisted projection without parsing tool details.
    for (const row of rows) {
      const event = rowToEvent(row).event;
      events.push(includeActivityDetails ? { seq: row.seq, event }
        : { seq: row.seq, ...deferActivityEventDetails(event) });
    }
    return { events, before: start > 1 ? start : null, cursor };
  }

private *historyRows(source: TaskRecordSource, taskId: string, from: number, through: number, compact: boolean) {
    while (from <= through) {
      const page = source.events(taskId, from, through, compact, HISTORY_PAGE_EVENTS);
      yield* page;
      if (page.length < HISTORY_PAGE_EVENTS) return;
      from = page[page.length - 1].seq + 1;
    }
  }

historyChanges(taskId: string, after: number, through?: number, includeActivityDetails = true): import("@palmagent/shared").TaskHistoryChangesResponse {
    const cursor = this.eventCursor(taskId);
    const end = Math.max(after, Math.min(through ?? cursor, cursor));
    const source = this.conversation.recordSource;
    const rows = end <= after ? [] : source ? source.events(taskId, after + 1, end, !includeActivityDetails, HISTORY_PAGE_EVENTS + 1) : this.db.prepare(`SELECT e.id, e.seq, e.task_id, e.kind,
      ${includeActivityDetails ? "e.payload_json" : "COALESCE(c.payload_json, e.payload_json)"} AS payload_json, e.ts, t.agent, t.session_id
      FROM events e JOIN tasks t ON t.id = e.task_id
      ${includeActivityDetails ? "" : "LEFT JOIN event_compact_payloads c ON c.event_id = e.id"}
      WHERE e.task_id = ? AND e.seq > ? AND e.seq <= ? ORDER BY e.seq LIMIT ?`)
      .all(taskId, after, end, HISTORY_PAGE_EVENTS + 1) as EventJoinRow[];
    const hasMore = rows.length > HISTORY_PAGE_EVENTS;
    const page = (hasMore ? rows.slice(0, HISTORY_PAGE_EVENTS) : rows).map((row) => {
      const event = rowToEvent(row).event;
      if (includeActivityDetails) return { seq: row.seq, event };
      const compact = deferActivityEventDetails(event);
      return { seq: row.seq, ...compact };
    });
    return { events: page, after, through: end, nextAfter: hasMore ? page.at(-1)!.seq : null };
  }

activityDetails(taskId: string, from: number, through: number): import("@palmagent/shared").TaskActivityDetailsResponse {
    const cursor = this.eventCursor(taskId);
    const end = Math.min(through, cursor);
    const rows = end < from ? [] : this.db.prepare(`SELECT e.id, e.seq, e.task_id, e.kind, e.payload_json, e.ts, t.agent, t.session_id
      FROM events e JOIN tasks t ON t.id = e.task_id
      WHERE e.task_id = ? AND e.seq >= ? AND e.seq <= ? AND e.kind IN ('tool_call', 'tool_result') ORDER BY e.seq`)
      .all(taskId, from, end) as EventJoinRow[];
    return { events: rows.map((row) => ({ seq: row.seq, event: rowToEvent(row).event })), from, through: end, cursor };
  }

latestHistoryPage(taskId: string, includeActivityDetails = true): import("@palmagent/shared").TaskHistoryResponse {
    const cursor = this.eventCursor(taskId);
    return this.historyPage(taskId, cursor + 1, cursor, includeActivityDetails);
  }

usageByAgent(): AgentUsage[] {
    // Do not retain a value observed inside a caller's transaction: a rollback
    // could otherwise leave a cache entry for a revision a later write reuses.
    const cacheable = !this.db.inTransaction;
    return this.db.transaction(() => {
      const { revision } = this.usageRevisionStmt.get() as { revision: number };
      if (cacheable && this.usageCache?.revision === revision) return structuredClone(this.usageCache.value);
      const value = this.aggregateUsageByAgent();
      if (cacheable) this.usageCache = { revision, value: structuredClone(value) };
      return value;
    })();
  }

private aggregateUsageByAgent(): AgentUsage[] {
    const acc = new Map<AgentKind, AgentUsage>();
    const bucket = (agent: AgentKind): AgentUsage => {
      let u = acc.get(agent);
      if (!u) {
        u = {
          agent, taskCount: 0, turnCount: 0, totalCostUsd: 0, durationMs: 0,
          inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, reasoningOutputTokens: 0, reported: [],
        };
        acc.set(agent, u);
      }
      return u;
    };
    // Tasks ever dispatched per agent (any final status counts as usage).
    for (const r of this.db.prepare(`SELECT agent, COUNT(*) AS n FROM tasks GROUP BY agent`).all() as {
      agent: string;
      n: number;
    }[]) {
      bucket(r.agent as AgentKind).taskCount = r.n;
    }
    // Fold every result payload into its owning agent's running totals.
    const rows = this.db.prepare(
      `SELECT t.agent AS agent, e.payload_json AS payload_json
       FROM events e JOIN tasks t ON t.id = e.task_id
       WHERE e.kind = 'result'`,
    ).all() as { agent: string; payload_json: string }[];
    const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);
    const add = (u: AgentUsage, key: NonNullable<AgentUsage["reported"]>[number], value: unknown) => {
      if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return;
      u[key] += value;
      if (!u.reported!.includes(key)) u.reported!.push(key);
    };
    for (const row of rows) {
      const u = bucket(row.agent as AgentKind);
      u.turnCount += 1;
      let parsed: unknown;
      try {
        parsed = JSON.parse(row.payload_json);
      } catch {
        continue;
      }
      if (!parsed || typeof parsed !== "object") continue;
      const p = parsed as Record<string, unknown>;
      add(u, "totalCostUsd", p.total_cost_usd);
      add(u, "durationMs", p.duration_ms);
      const usage = p.usage;
      if (usage && typeof usage === "object") {
        const g = usage as Record<string, unknown>;
        // Claude reports cache reads/creation separately from uncached input;
        // Codex already includes cached tokens in its input total.
        add(u, "inputTokens", row.agent === "claude" && typeof g.input_tokens === "number" && Number.isFinite(g.input_tokens) && g.input_tokens >= 0
          ? num(g.input_tokens) + num(g.cache_read_input_tokens) + num(g.cache_creation_input_tokens) : g.input_tokens);
        add(u, "cachedInputTokens", row.agent === "claude" ? g.cache_read_input_tokens : g.cached_input_tokens);
        add(u, "outputTokens", g.output_tokens);
        add(u, "reasoningOutputTokens", g.reasoning_output_tokens);
      }
    }
    return [...acc.values()].sort((a, b) => a.agent.localeCompare(b.agent));
  }

insertApproval(taskId: string, eventId: number | null, requestJson: string | null, decision: string, decidedAt: number) {
    this.db.prepare(
      `INSERT INTO approvals (task_id, event_id, request_json, decision, decided_at) VALUES (?, ?, ?, ?, ?)`,
    ).run(taskId, eventId, requestJson, decision, decidedAt);
  }

upsertPushSub(sub: PushSubscriptionJson, now: number) {
    this.db.prepare(
      `INSERT INTO push_subs (endpoint, subscription_json, created_at) VALUES (?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET subscription_json = excluded.subscription_json`,
    ).run(sub.endpoint, JSON.stringify(sub), now);
  }

deletePushSub(endpoint: string) {
    this.db.prepare(`DELETE FROM push_subs WHERE endpoint = ?`).run(endpoint);
  }

listPushSubs(): PushSubscriptionJson[] {
    const rows = this.db.prepare(`SELECT subscription_json FROM push_subs`).all() as {
      subscription_json: string;
    }[];
    return rows.map((r) => JSON.parse(r.subscription_json) as PushSubscriptionJson);
  }
}
