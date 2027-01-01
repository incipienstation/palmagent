import { watch } from "node:fs";
import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { basename, dirname } from "node:path";
import { ensurePrivateFile, ensurePrivateParent } from "../../../../platform/filesystem/private-files.js";
import type { PinkyDelivery, PinkyChoice, AgentKind, InputAttachment, SkillSelection, PinkyAction, QuestionAnswer, PinkyActivity, PinkyPrompt, PinkyWork } from "@palmagent/shared";
import type { PinkyBrainInput } from "@palmagent/shared/executions";

export interface Assignment {
  brain: PinkyBrainInput;
  agent: AgentKind;
  cwd: string;
  providerHome?: string;
  model?: string;
  effort?: string;
  permission?: string;
  directories?: string[];
  images?: InputAttachment[];
  skills?: SkillSelection[];
  request: string;
  assignment: string;
}

export interface Job {
  id: string;
  room: string;
  execution: string;
  state: "review" | "queued" | "running" | "report";
  input: Assignment & { report?: string };
  outcome?: NonNullable<PinkyWork["outcome"]>;
  summary?: string;
}

export type WorkerAction = Exclude<PinkyAction, { type: "policy" }>;
export interface DeliveryBody {
  action: WorkerAction;
  request?: string;
  response?: { key: string; text: string; replyKey?: number; choice?: PinkyChoice };
}
export interface Delivery extends PinkyDelivery {
  job: string; room: string; execution: string; key: string; command: string; due: number;
  body: DeliveryBody;
}
export type WorkerTarget = {
  id: string;
  requestKey: number;
  match?: { prompt: PinkyPrompt; request: string; posted: number };
  answers?: QuestionAnswer[];
};

// The foreground host commits here before acknowledging. Only the application
// owner drains the queue. The unique execution ID survives an ownership change.
export class PinkyJobs {
  private readonly db: Database.Database;
  constructor(path: string) {
    ensurePrivateParent(dirname(path));
    const db = this.db = new Database(path);
    try {
      ensurePrivateFile(path);
      db.pragma("journal_mode = WAL");
      db.pragma("synchronous = FULL");
      db.exec(`CREATE TABLE IF NOT EXISTS jobs (
        id TEXT PRIMARY KEY, room TEXT NOT NULL, execution TEXT NOT NULL UNIQUE,
        state TEXT NOT NULL, input TEXT NOT NULL, outcome TEXT, summary TEXT
      );
      CREATE TABLE IF NOT EXISTS review_policy (room TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS decisions (
        id TEXT PRIMARY KEY, job TEXT NOT NULL, request TEXT NOT NULL, prompt TEXT, posted INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS job_decisions ON decisions(job,request);
      CREATE TABLE IF NOT EXISTS worker_outbox (
        seq INTEGER PRIMARY KEY AUTOINCREMENT, job TEXT NOT NULL REFERENCES jobs(id),
        key TEXT NOT NULL, command TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, body TEXT,
        state TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, due INTEGER NOT NULL DEFAULT 0,
        reason TEXT, UNIQUE(job,key)
      );
      CREATE INDEX IF NOT EXISTS pending_delivery ON worker_outbox(job,seq) WHERE body IS NOT NULL;
      CREATE TABLE IF NOT EXISTS worker_inbox (
        job TEXT NOT NULL REFERENCES jobs(id), request TEXT NOT NULL, PRIMARY KEY(job,request)
      );
      INSERT OR IGNORE INTO worker_inbox SELECT job,request FROM decisions WHERE request LIKE 'async:%';
      CREATE INDEX IF NOT EXISTS pending_jobs ON jobs(state) WHERE state<>'done';`);
    } catch (error) { db.close(); throw error; }
  }

  close() { this.db.close(); }

  watch(changed: () => void) {
    const base = basename(this.db.name);
    const dir = dirname(this.db.name);
    const barrier = this.db.transaction(() => {});
    let watcher: ReturnType<typeof watch> | undefined;
    let retry: NodeJS.Timeout | undefined;
    let closed = false;
    function subscribe() {
      watcher = watch(dir, { persistent: false }, (_event, name) => {
        if (!name || name === base || name === base + "-wal") reconcile();
      });
      watcher.on("error", () => {
        watcher?.close();
        watcher = undefined;
        reschedule();
      });
    }
    function reschedule() {
      if (!closed) retry ??= setTimeout(reconcile, 1000).unref();
    }
    function reconcile() {
      clearTimeout(retry);
      retry = undefined;
      if (closed) return;
      try {
        if (!watcher) subscribe();
        // A WAL notification can precede commit. Wait for the writer
        // before asking the consumer to take a fresh snapshot.
        barrier.immediate();
        changed();
      } catch { reschedule(); }
    }
    subscribe();
    return () => { closed = true; clearTimeout(retry); watcher?.close(); };
  }

  enqueue(room: string, id: string, input: Assignment) {
    this.db.transaction(() => {
      const review = this.review(room);
      const added = this.db.prepare("INSERT INTO jobs(id,room,execution,state,input) VALUES (?,?,?,?,?) ON CONFLICT(id) DO NOTHING")
        .run(id, room, randomUUID(), review ? "review" : "queued", JSON.stringify(input));
      if (added.changes && review) this.ask(id, "", { id: id + ":review", kind: "review",
        assignment: input.assignment, agent: input.agent, permission: input.permission });
    }).immediate();
  }

  hasWork(room: string) {
    return !!this.db.prepare("SELECT 1 FROM jobs WHERE room=? AND state<>'done' LIMIT 1").get(room);
  }

  review(room: string) {
    return !!this.db.prepare("SELECT 1 FROM review_policy WHERE room=?").get(room);
  }

  setReview(room: string, review: boolean) {
    this.db.prepare(review ? "INSERT OR IGNORE INTO review_policy VALUES (?)" : "DELETE FROM review_policy WHERE room=?").run(room);
  }

  // Keep resolved keys until the execution is final. Replaying an old prompt
  // after a server replacement must never open it a second time.
  ask(job: string, request: string, prompt: PinkyPrompt) {
    this.db.transaction(() => {
      if (request.startsWith("async:") && !this.db.prepare("INSERT OR IGNORE INTO worker_inbox VALUES (?,?)").run(job, request).changes) return;
      this.db.prepare("INSERT OR IGNORE INTO decisions(id,job,request,prompt) VALUES (?,?,?,?)")
        .run(prompt.id, job, request, JSON.stringify(prompt));
    }).immediate();
  }

  resolve(job: string, request: string) {
    this.db.prepare("UPDATE decisions SET prompt=NULL WHERE job=? AND request=?").run(job, request);
  }

  posted(id: string, key: number) {
    this.db.prepare("UPDATE decisions SET posted=? WHERE id=?").run(key, id);
  }

  prompts(job: string) {
    const rows = this.db.prepare("SELECT request,prompt,posted FROM decisions WHERE job=? AND prompt IS NOT NULL ORDER BY rowid")
      .all(job) as { request: string; prompt: string; posted: number }[];
    return rows.map(row => ({ ...row, prompt: JSON.parse(row.prompt) as PinkyPrompt }));
  }

  target(room: string, action: WorkerAction): WorkerTarget | undefined {
    const controlling = action.type === "stop" || action.type === "guide";
    const job = this.pending().find(j => j.room === room && j.id === (controlling ? action.id : action.id.split(":")[0]));
    if (!job || job.state === "report") return;
    const target: WorkerTarget = { id: job.id, requestKey: job.input.brain.requestKey };
    const pending = this.prompts(job.id);
    if (controlling) return job.state === "running" && (action.type === "stop" || !pending.length) ? target : undefined;
    const match = pending.find(d => d.prompt.id === action.id);
    if (!match) return;
    const { prompt } = match;
    if (action.type === "permission") {
      if (prompt.kind === "review" ? job.state !== "review" : prompt.kind !== "permission" || job.state !== "running") return;
      return { ...target, match };
    }
    if (job.state !== "running" || prompt.kind !== "question" || action.answers.length > prompt.questions.length) return;
    const answers: QuestionAnswer[] = [];
    for (const [i, answer] of action.answers.entries()) {
      const q = prompt.questions[i];
      if (!q || !q.multiSelect && answer.selected.length > 1 ||
        answer.selected.some(label => !q.options.some(option => option.label === label))) return;
      answers.push({ ...answer, question: q.question, questionId: q.id });
    }
    return { ...target, match, answers };
  }

  queueDelivery(job: string, key: string, command: string, body: DeliveryBody) {
    return !!this.db.prepare(`INSERT INTO worker_outbox(job,key,command,kind,body,state)
      SELECT id,?,?,?,?,'queued' FROM jobs WHERE id=? AND state='running'
      ON CONFLICT(job,key) DO UPDATE SET seq=excluded.seq,command=excluded.command,body=excluded.body,state='queued',
        attempts=0,due=0,reason=NULL WHERE worker_outbox.state='failed' AND excluded.kind!='guide'`)
      .run(key, command, body.action.type, JSON.stringify(body), job).changes;
  }

  deliveries() {
    const rows = this.db.prepare(`SELECT d.*,j.room,j.execution FROM worker_outbox d JOIN jobs j ON j.id=d.job
      WHERE d.body IS NOT NULL ORDER BY d.seq`).all() as (Omit<Delivery, "body"> & {body: string})[];
    return rows.map(row => ({ ...row, body: JSON.parse(row.body) as DeliveryBody }));
  }

  deliveryState(command: string, state: PinkyDelivery["state"], reason?: PinkyDelivery["reason"], due = 0) {
    return !!this.db.prepare(`UPDATE worker_outbox SET state=?,reason=?,due=?,attempts=attempts+(?='sending'),
      body=CASE WHEN ? IN ('confirmed','unconfirmed','failed') THEN NULL ELSE body END
      WHERE command=? AND body IS NOT NULL AND (?!='sending' OR state IN ('queued','retry'))`).run(state, reason ?? null, due, state, state, command, state).changes;
  }

  decideStart(id: string, allow: boolean) {
    return this.db.transaction(() => {
      const changed = this.db.prepare("UPDATE jobs SET state=?,outcome=?,summary=? WHERE id=? AND state='review'")
        .run(allow ? "queued" : "report", allow ? null : "failed", allow ? null : "The user declined. Work did not start.", id);
      if (changed.changes) this.resolve(id, "");
      return !!changed.changes;
    }).immediate();
  }

  // Preserve a way back to outstanding decisions without presenting a room picker.
  earlierDecisionRoom(home: string): string | undefined {
    return this.db.prepare(`SELECT jobs.room FROM jobs JOIN decisions ON decisions.job=jobs.id
      WHERE jobs.state IN ('review','running') AND jobs.room<>? AND decisions.prompt IS NOT NULL
      ORDER BY decisions.rowid LIMIT 1`).pluck().get(home) as string | undefined;
  }

  activity(room: string): PinkyActivity {
    const rows = this.db.prepare(`SELECT id,substr(json_extract(input,'$.request'),1,1000) AS request,state,outcome,
      substr(summary,1,1000) AS summary FROM jobs WHERE room=? AND (state!='done' OR rowid IN
      (SELECT rowid FROM jobs WHERE room=? AND state='done' ORDER BY rowid DESC LIMIT 20))
      ORDER BY state='done',rowid DESC`).all(room, room) as PinkyWork[];
    const recent = this.db.prepare(`SELECT kind,state,attempts,reason FROM worker_outbox WHERE job=? ORDER BY seq DESC LIMIT 5`);
    return { review: this.review(room), jobs: rows.map(row => ({ ...row,
      deliveries: recent.all(row.id) as PinkyDelivery[],
      prompts: row.state === "done" || row.state === "report" ? [] : this.prompts(row.id).map(d => d.prompt) })) };
  }

  status(room: string) {
    return this.activity(room).jobs.slice(0, 8).map(({request, state, outcome, summary, prompts}) =>
      ({ request, state, outcome, summary, waitingFor: prompts.map(p => p.kind) }));
  }

  pending() {
    const rows = this.db.prepare("SELECT * FROM jobs WHERE state<>'done' ORDER BY rowid").all() as
      (Omit<Job, "input"> & { input: string })[];
    return rows.map(row => ({ ...row, input: JSON.parse(row.input) as Assignment }));
  }

  claim(id: string) {
    // Only the initial launch consumes these bytes. Reattachment reads the retained
    // execution by ID and never resubmits the prompt, attachments or skills.
    return this.db.prepare(`UPDATE jobs SET state='running',input=json_remove(input,'$.images','$.skills')
      WHERE id=? AND state='queued'`).run(id).changes === 1;
  }

  progress(id: string, summary: string) {
    this.db.prepare("UPDATE jobs SET summary=? WHERE id=? AND state='running'").run(summary, id);
  }

  finish(id: string, outcome: Job["outcome"], summary: string, report?: string) {
    // Keep the readable fallback and its source in one transition. Delivery
    // drops the private input, leaving only the bounded Activity preview.
    this.db.prepare(`UPDATE jobs SET state='report',outcome=?,summary=?,input=json_set(input,'$.report',?)
      WHERE id=? AND state='running'`).run(outcome, summary, report ?? null, id);
  }

  delivered(id: string, summary?: string) {
    this.db.prepare("DELETE FROM decisions WHERE job=? AND EXISTS(SELECT 1 FROM jobs WHERE id=? AND state='report')").run(id, id);
    this.db.prepare(`UPDATE jobs SET state='done', input=json_object('request',json_extract(input,'$.request')),
      summary=substr(coalesce(?,summary),1,1000) WHERE id=? AND state='report'`).run(summary ?? null, id);
  }
}
