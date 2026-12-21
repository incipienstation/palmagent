import Database from "better-sqlite3";
import { dirname } from "node:path";
import type { PinkyMemory, PinkyMemoryState } from "@palmagent/shared";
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
      `);
    } catch (error) { db.close(); throw error; }
  }

  close() { this.db.close(); }

  settings() {
    return this.db.prepare("SELECT * FROM settings WHERE id=1").get() as {
      enabled: number; research: PinkyMemoryState["research"]; barrier: number;
      next: number; digest: string | null; revision: number;
    };
  }

  read(): PinkyMemoryState {
    const { enabled, research } = this.settings();
    const notes = this.db.prepare("SELECT * FROM notes ORDER BY id DESC").all() as PinkyMemory[];
    return { enabled: !!enabled, research, notes };
  }

  enable(enabled: boolean, now: number) {
    this.db.prepare("UPDATE settings SET enabled=?, barrier=?, revision=revision+1 WHERE id=1 AND enabled<>?")
      .run(+enabled, now, +enabled);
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
      const { enabled, barrier } = this.settings();
      if (!enabled || at <= barrier) return "Memory disabled or changed since this request.";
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

  research(brain: PinkyMemoryState["research"]) {
    this.db.prepare("UPDATE settings SET research=?, revision=revision+1 WHERE id=1").run(brain);
  }

  claim(revision: number, now: number) {
    return !!this.db.prepare(`UPDATE settings SET next=? WHERE id=1 AND revision=? AND next<=?
      AND enabled=1 AND research IS NOT NULL`).run(now + 86_400_000, revision, now).changes;
  }

  reviewed(digest: string) {
    this.db.prepare("UPDATE settings SET digest=? WHERE id=1").run(digest);
  }
}
