import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { dirname } from "node:path";
import { ensurePrivateFile, ensurePrivateParent } from "../../../../platform/filesystem/private-files.js";
import type { AgentKind, InputAttachment, SkillSelection } from "@palmagent/shared";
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
  state: "queued" | "running" | "report";
  input: Assignment;
  outcome?: "completed" | "failed" | "unconfirmed";
  summary?: string;
}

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
      CREATE INDEX IF NOT EXISTS pending_jobs ON jobs(state) WHERE state<>'done';`);
    } catch (error) { db.close(); throw error; }
  }

  close() { this.db.close(); }

  enqueue(room: string, id: string, input: Assignment) {
    this.db.prepare("INSERT INTO jobs(id,room,execution,state,input) VALUES (?,?,?,'queued',?) ON CONFLICT(id) DO NOTHING")
      .run(id, room, randomUUID(), JSON.stringify(input));
  }

  status(room: string) {
    return this.db.prepare(`SELECT substr(json_extract(input,'$.request'),1,1000) AS request, state, outcome,
      substr(summary,1,1000) AS summary FROM jobs WHERE room=? ORDER BY rowid DESC LIMIT 8`).all(room);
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

  finish(id: string, outcome: Job["outcome"], summary: string) {
    this.db.prepare("UPDATE jobs SET state='report',outcome=?,summary=? WHERE id=? AND state='running'").run(outcome, summary, id);
  }

  delivered(id: string) {
    this.db.prepare(`UPDATE jobs SET state='done', input=json_object('request',json_extract(input,'$.request')),
      summary=substr(summary,1,1000) WHERE id=? AND state='report'`).run(id);
  }
}
