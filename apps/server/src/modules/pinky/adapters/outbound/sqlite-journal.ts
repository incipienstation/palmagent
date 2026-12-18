import { dirname } from "node:path";
import { isDeepStrictEqual } from "node:util";
import Database from "better-sqlite3";
import { ensurePrivateFile, ensurePrivateParent } from "../../../../platform/filesystem/private-files.js";
import type { Journal } from "../../application/ports/outbound/runtime.js";
import type { Decision, Observation, Outcome, Turn } from "../../domain/decision.js";

interface Step { decision: string; result: string | null }
interface Entry { room: string; id: string; event: string; outcome: string | null; delivered: number; enqueued: number }

export class SqliteJournal implements Journal {
  private readonly db: Database.Database;
  constructor(path: string) {
    ensurePrivateParent(dirname(path));
    const db = this.db = new Database(path);
    try {
      ensurePrivateFile(path);
      db.pragma("journal_mode = WAL");
      db.pragma("synchronous = FULL");
      db.exec(`
        CREATE TABLE IF NOT EXISTS turns (
          room TEXT NOT NULL, id TEXT NOT NULL, event TEXT NOT NULL, outcome TEXT,
          enqueued INTEGER NOT NULL DEFAULT 0, delivered INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(room,id)
        );
        CREATE TABLE IF NOT EXISTS calls (
          room TEXT NOT NULL, id TEXT NOT NULL, step INTEGER NOT NULL, decision TEXT NOT NULL, result TEXT,
          PRIMARY KEY(room,id,step), FOREIGN KEY(room,id) REFERENCES turns(room,id)
        );
      `);
    } catch (error) { db.close(); throw error; }
  }

  close() { this.db.close(); }

  // The latest tool also describes the follow-up inference processing its result.
  currentTool(room: string, runId: string): string | undefined {
    const value = this.db.prepare(`SELECT json_extract(c.decision,'$.name') FROM calls c
      JOIN turns t ON t.room=c.room AND t.id=c.id
      WHERE c.room=? AND c.id=? AND t.outcome IS NULL ORDER BY c.step DESC LIMIT 1`).pluck().get(room, runId);
    return typeof value === "string" ? value : undefined;
  }

  admit({ roomId, eventId, event }: Turn) {
    const key = [roomId, eventId];
    const input = JSON.stringify(event);
    this.db.prepare("INSERT INTO turns(room,id,event) VALUES (?,?,?) ON CONFLICT DO NOTHING").run(...key, input);
    const saved = this.db.prepare("SELECT event FROM turns WHERE room=? AND id=?").pluck().get(...key);
    if (typeof saved !== "string" || !isDeepStrictEqual(JSON.parse(saved), event)) throw new Error("Pinky event identity already used for another input");
  }

  read({ roomId, eventId }: Turn) {
    const key = [roomId, eventId];
    const entry = this.db.prepare("SELECT outcome,delivered,enqueued FROM turns WHERE room=? AND id=?").get(...key) as Entry;
    const observations: Observation[] = [];
    if (entry.outcome) return { observations, enqueued: !!entry.enqueued, delivered: !!entry.delivered, decision: JSON.parse(entry.outcome) as Outcome };
    const rows = this.db.prepare("SELECT decision,result FROM calls WHERE room=? AND id=? ORDER BY step").all(...key) as Step[];
    for (const row of rows) {
      const call = JSON.parse(row.decision) as Observation["call"];
      if (row.result === null) return { observations, delivered: false, decision: call };
      observations.push({ call, result: row.result });
    }
    return { observations, delivered: false };
  }

  decide({ roomId, eventId }: Turn, step: number, decision: Decision): Decision {
    // Guard against a stale inference overwriting a recorded call or terminal action.
    const key = [roomId, eventId];
    const encoded = JSON.stringify(decision);
    if (!isDeepStrictEqual(JSON.parse(encoded), decision)) throw new Error("Pinky decisions must be JSON compatible");
    this.db.transaction(() => {
      const row = this.db.prepare(`SELECT outcome,
        (SELECT count(*) FROM calls WHERE room=? AND id=? AND result IS NOT NULL) AS completed,
        (SELECT count(*) FROM calls WHERE room=? AND id=?) AS started
        FROM turns WHERE room=? AND id=?`).get(...key, ...key, ...key) as
        { outcome: string | null; started: number; completed: number };
      if (row.outcome !== null || row.started !== step || row.completed !== step)
        throw new Error("Stale Pinky decision");
      if (decision.type === "tool_call")
        this.db.prepare("INSERT INTO calls(room,id,step,decision) VALUES (?,?,?,?)").run(...key, step, encoded);
      else this.db.prepare("UPDATE turns SET outcome=? WHERE room=? AND id=?").run(encoded, ...key);
    }).immediate();
    return decision;
  }

  observe({ roomId, eventId }: Turn, step: number, result: string): string {
    const stored = this.db.prepare(`UPDATE calls SET result=coalesce(result,?)
      WHERE room=? AND id=? AND step=? RETURNING result`).pluck().get(result, roomId, eventId, step);
    if (typeof stored !== "string") throw new Error("Unknown Pinky tool call");
    return stored;
  }

  /** Resume incomplete turns and redeliver committed outcomes with the same identity. */
  pending(): Turn[] {
    const rows = this.db.prepare("SELECT room,id,event FROM turns WHERE delivered=0 ORDER BY rowid").all() as Entry[];
    return rows.map(row => ({ roomId: row.room, eventId: row.id, event: JSON.parse(row.event) }));
  }

  markEnqueued({ roomId, eventId }: Turn) {
    this.db.prepare("UPDATE turns SET enqueued=1 WHERE room=? AND id=?").run(roomId, eventId);
  }

  acknowledge({ roomId, eventId }: Turn) {
    const update = this.db.prepare("UPDATE turns SET delivered=1 WHERE room=? AND id=? AND outcome IS NOT NULL");
    if (!update.run(roomId, eventId).changes) throw new Error("Pinky decision has not committed");
  }
}
