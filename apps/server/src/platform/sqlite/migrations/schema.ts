import type Database from "better-sqlite3";
import { readFileSync } from "node:fs";
import columns from "../../../../../task-watch/internal/schema/columns.json" with { type: "json" };

type Schema = "product" | "queues" | "journal";
declare const __PALMAGENT_SQL__: Record<Schema, string>;

export function schemaSQL(name: Schema): string {
  return typeof __PALMAGENT_SQL__ === "undefined"
    ? readFileSync(new URL(`../../../../../task-watch/internal/schema/${name}.sql`, import.meta.url), "utf8")
    : __PALMAGENT_SQL__[name];
}

// Compatibility for standalone tools, in-memory fixtures and source-only
// hosts. Both bootstrap paths consume the same additive definitions.
export function migrateSchema(db: Database.Database) {
  db.transaction(() => {
    db.exec(schemaSQL("product"));
    for (const [table, definitions] of Object.entries(columns)) {
      const existing = new Set((db.pragma(`table_info(${table})`) as { name: string }[]).map(c => c.name));
      for (const definition of definitions) {
        const name = definition.split(" ")[0];
        if (existing.has(name)) continue;
        db.exec(`ALTER TABLE ${table} ADD COLUMN ${definition}`);
        if (table === "enroll_tokens" && name === "session_token") db.exec("DELETE FROM enroll_tokens");
      }
    }
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='ready_message_queues'").get()) {
      db.exec(schemaSQL("queues"));
    }
    db.exec("CREATE INDEX IF NOT EXISTS idx_routine_dispatch ON routine_runs(id) WHERE dispatch_json IS NOT NULL");
    db.exec("CREATE INDEX IF NOT EXISTS idx_routine_due ON routines(kind, next_run_at) WHERE enabled=1 AND preset!='manual' AND schedule!=''");
  }).immediate();
}
