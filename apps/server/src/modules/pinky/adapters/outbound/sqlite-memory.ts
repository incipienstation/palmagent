import Database from "better-sqlite3";
import { dirname } from "node:path";
import type { PinkyMemory, PinkyMemoryState, PinkyDevice, PinkyPreferenceChange } from "@palmagent/shared";
import { ensurePrivateFile, ensurePrivateParent } from "../../../../platform/filesystem/private-files.js";
import type { MemoryBook, MemoryChange } from "../../application/ports/outbound/memory.js";
import { consolidate } from "../../application/use-cases/memory.js";

export class SqliteMemory implements MemoryBook {
  private readonly db: Database.Database;
  constructor(path: string) {
    ensurePrivateParent(dirname(path));
    const db = this.db = new Database(path);
    try {
      ensurePrivateFile(path);
      db.pragma("journal_mode = WAL");
      db.exec(`
        CREATE TABLE IF NOT EXISTS notes (
          id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, space TEXT,
          topic TEXT NOT NULL, text TEXT NOT NULL, source TEXT NOT NULL, updatedAt INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS receipts (id TEXT PRIMARY KEY, result TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS settings (
          id INTEGER PRIMARY KEY, enabled INTEGER DEFAULT 1, barrier INTEGER DEFAULT 0,
          research TEXT, next INTEGER DEFAULT 0, digest TEXT, revision INTEGER DEFAULT 0
        );
        INSERT OR IGNORE INTO settings(id) VALUES (1);
        CREATE TABLE IF NOT EXISTS assistant (
          id INTEGER PRIMARY KEY CHECK(id=1), enabled INTEGER NOT NULL, brain TEXT NOT NULL,
          wake_at INTEGER, reason TEXT
        );
      `);
    } catch (error) { db.close(); throw error; }
  }

  close() { this.db.close(); }

  settings() {
    // Older builds stored a separate memory pause here. Leave the column for
    // rollback, but only the installation's assistant switch controls recall.
    return this.db.prepare("SELECT barrier, next, digest, revision FROM settings WHERE id=1").get() as {
      barrier: number;
      next: number; digest: string | null; revision: number;
    };
  }

  read(): PinkyMemoryState {
    const enabled = !!this.assistant()?.enabled;
    const notes = this.db.prepare("SELECT * FROM notes ORDER BY id DESC").all() as PinkyMemory[];
    return { enabled, notes };
  }

  forget(id: number, now: number) {
    this.db.transaction(() => {
      if (this.db.prepare("DELETE FROM notes WHERE id=?").run(id).changes)
        this.db.prepare("UPDATE settings SET barrier=?, revision=revision+1 WHERE id=1").run(now);
    }).immediate();
  }

  apply(change: MemoryChange): string {
    return this.db.transaction(() => {
      const { receipt, at, source, note } = change;
      const saved = this.db.prepare("SELECT result FROM receipts WHERE id=?").pluck().get(receipt);
      if (typeof saved === "string") return saved;
      const { barrier } = this.settings();
      if (!this.assistant()?.enabled || at <= barrier) return "Memory disabled or changed since this request.";
      const { ids, error } = consolidate(this.read().notes, change);
      if (!ids) return error;
      for (const id of ids) this.db.prepare("DELETE FROM notes WHERE id=?").run(id);
      if (note) this.db.prepare("INSERT INTO notes(kind,space,topic,text,source,updatedAt) VALUES (?,?,?,?,?,?)")
        .run(note.kind, note.space, note.topic, note.text, source, at);
      this.db.prepare("UPDATE settings SET revision=revision+1, barrier=max(barrier,?) WHERE id=1").run(note ? 0 : at);
      const result = note ? "Saved." : "Forgotten.";
      this.db.prepare("INSERT INTO receipts VALUES (?,?)").run(receipt, result);
      return result;
    }).immediate();
  }

  assistant() {
    return this.db.prepare("SELECT * FROM assistant WHERE id=1").get() as {
      enabled: number; brain: NonNullable<PinkyDevice["brain"]>; wake_at: number | null; reason: string | null;
    } | undefined;
  }

  configure(change: PinkyPreferenceChange) {
    this.db.transaction(() => {
      const current = this.assistant();
      if (change.type === "brain" && !current?.enabled) return;
      if (change.type === "enable" && change.migrate && current) return;
      const enabled = change.type !== "disable";
      const brain = enabled ? change.brain : "chat";
      if (current?.enabled === +enabled && current.brain === brain) return;
      // A disabled installation cannot be reactivated by a second browser migrating an old local flag.
      this.db.prepare("INSERT OR REPLACE INTO assistant(id, enabled, brain) VALUES(1, ?, ?)").run(+enabled, brain);
      // A late tool result from a disabled session must not reappear on reactivation.
      this.db.prepare("UPDATE settings SET research=NULL, revision=revision+1, barrier=max(barrier,?) WHERE id=1")
        .run(enabled ? 0 : Date.now());
    }).immediate();
  }

  claim(revision: number, now: number) {
    // Reserve before calling a provider. A restart or failed inference cannot spin on a busy project.
    return !!this.db.prepare(`UPDATE settings SET next=? WHERE id=1 AND revision=? AND next<=?
      AND EXISTS(SELECT 1 FROM assistant WHERE enabled=1)`).run(now + 3_600_000, revision, now).changes;
  }

  reviewed(digest: string, now: number, wait?: { until: number; reason: string }) {
    this.db.transaction(() => {
      this.db.prepare("UPDATE settings SET digest=? WHERE id=1").run(digest);
      if (wait) this.db.prepare("UPDATE assistant SET wake_at=?, reason=? WHERE id=1").run(wait.until, wait.reason);
      else this.db.prepare("UPDATE assistant SET wake_at=NULL, reason=NULL WHERE id=1 AND wake_at<=?").run(now);
    }).immediate();
  }
}
