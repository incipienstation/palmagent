import type Database from "better-sqlite3";
export function migrateSchema(db: Database.Database) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS repos (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        path TEXT NOT NULL,
        default_base_ref TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_repos_path_created ON repos(path, created_at);
      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        repo_id TEXT NOT NULL REFERENCES repos(id),
        agent TEXT NOT NULL,
        title TEXT,
        prompt TEXT NOT NULL,
        status TEXT NOT NULL,
        interrupted INTEGER NOT NULL DEFAULT 0,
        session_id TEXT,
        branch TEXT,
        worktree_path TEXT,
        permission TEXT NOT NULL,
        model TEXT,
        effort TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        last_activity_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS attachments (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        media_type TEXT NOT NULL,
        size INTEGER NOT NULL,
        digest TEXT NOT NULL,
        UNIQUE(task_id, digest)
      );
      CREATE TABLE IF NOT EXISTS delivered_images (
        id INTEGER PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        source_path TEXT NOT NULL,
        attachment_id TEXT NOT NULL REFERENCES attachments(id) ON DELETE CASCADE,
        UNIQUE(task_id, source_path, attachment_id)
      );
      CREATE TABLE IF NOT EXISTS pinky_preferences (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        language TEXT NOT NULL CHECK (language IN ('en', 'ko'))
      );
      CREATE TABLE IF NOT EXISTS pinky_reply_language (
        id INTEGER PRIMARY KEY CHECK (id = 1), language TEXT,
        source_ts INTEGER NOT NULL, source_room TEXT NOT NULL, source_key INTEGER NOT NULL
      );
      INSERT OR IGNORE INTO pinky_reply_language (id, language, source_ts, source_room, source_key)
        VALUES (1, (SELECT language FROM pinky_preferences WHERE id=1), 0, '', 0);
      CREATE TABLE IF NOT EXISTS pinky_reminder_requests (
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        run_id TEXT NOT NULL, source_key INTEGER NOT NULL, time_zone TEXT,
        endpoint TEXT, scheduled_at INTEGER, topic TEXT,
        PRIMARY KEY(task_id, run_id, source_key)
      );
      CREATE TABLE IF NOT EXISTS pinky_reminders (
        task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
        due_at INTEGER NOT NULL, endpoint TEXT, announced INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_pinky_due ON pinky_reminders(due_at) WHERE announced = 0;
      CREATE TABLE IF NOT EXISTS pinky_message_reminders (
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        source_key INTEGER NOT NULL, reply_json TEXT NOT NULL, due_at INTEGER NOT NULL, endpoint TEXT, reminder_text TEXT,
        PRIMARY KEY(task_id, source_key)
      );
      CREATE INDEX IF NOT EXISTS idx_pinky_message_due ON pinky_message_reminders(due_at);
      CREATE VIEW IF NOT EXISTS pinky_active_reminders AS
        SELECT task_id, 0 AS source_key, NULL AS reply_json, due_at, endpoint, NULL AS reminder_text FROM pinky_reminders
          WHERE announced=0 AND due_at BETWEEN 1 AND 8640000000000000
        UNION ALL SELECT task_id, source_key, reply_json, due_at, endpoint, reminder_text FROM pinky_message_reminders;
      CREATE TABLE IF NOT EXISTS task_message_state (
        task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
        state TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        task_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        kind TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        ts INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_events_task_seq ON events(task_id, seq);
      CREATE INDEX IF NOT EXISTS idx_pinky_notes ON events(task_id, seq)
        WHERE kind='assistant_text' AND json_valid(payload_json) AND json_extract(payload_json, '$.messageId') GLOB 'pinky-note:*';
      CREATE TABLE IF NOT EXISTS session_imports (
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        source_id TEXT NOT NULL,
        text_length INTEGER,
        text_hash TEXT,
        PRIMARY KEY(task_id, source_id)
      );
      CREATE TABLE IF NOT EXISTS session_event_sources (
        event_id INTEGER UNIQUE REFERENCES events(id) ON DELETE SET NULL,
        task_id TEXT NOT NULL, source_id TEXT NOT NULL,
        text_start INTEGER, text_end INTEGER,
        UNIQUE(task_id, source_id, text_end),
        FOREIGN KEY(task_id, source_id) REFERENCES session_imports(task_id, source_id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS missing_session_text ON session_event_sources(task_id, source_id, text_start)
        WHERE event_id IS NULL;
      CREATE TRIGGER IF NOT EXISTS invalidate_session_event BEFORE DELETE ON events BEGIN
        DELETE FROM session_imports WHERE (task_id,source_id) IN
          (SELECT task_id,source_id FROM session_event_sources WHERE event_id=OLD.id AND text_end IS NULL);
      END;
      CREATE TABLE IF NOT EXISTS approvals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        task_id TEXT NOT NULL,
        event_id INTEGER,
        request_json TEXT,
        decision TEXT,
        decided_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS push_subs (
        endpoint TEXT PRIMARY KEY,
        subscription_json TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS routines (
        id TEXT PRIMARY KEY,
        repo_id TEXT NOT NULL REFERENCES repos(id),
        agent TEXT NOT NULL,
        title TEXT,
        prompt TEXT NOT NULL,
        permission TEXT NOT NULL,
        model TEXT,
        effort TEXT,
        preset TEXT NOT NULL DEFAULT 'custom',
        schedule TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        last_run_at INTEGER,
        next_run_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      -- Run history: one row per fire / run-now / skipped-while-down (no catch-up).
      CREATE TABLE IF NOT EXISTS routine_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        routine_id TEXT NOT NULL,
        fired_at INTEGER NOT NULL,
        status TEXT NOT NULL,
        task_id TEXT,
        note TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_routine_runs ON routine_runs(routine_id, fired_at);
      -- In-app WebAuthn auth. One logical
      -- user, N passkeys (one row per device). Sessions are opaque random tokens;
      -- enroll_tokens are short-lived, host-CLI-minted, single-use registration grants.
      CREATE TABLE IF NOT EXISTS webauthn_credentials (
        credential_id TEXT PRIMARY KEY,
        public_key TEXT NOT NULL,
        counter INTEGER NOT NULL,
        transports TEXT,
        label TEXT,
        created_at INTEGER NOT NULL,
        last_used_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS auth_sessions (
        token TEXT PRIMARY KEY,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        label TEXT
      );
      CREATE TABLE IF NOT EXISTS auth_policy (id INTEGER PRIMARY KEY CHECK(id = 1), epoch INTEGER NOT NULL);
      INSERT OR IGNORE INTO auth_policy VALUES (1, 0);
      CREATE TABLE IF NOT EXISTS auth_policy (
        id INTEGER PRIMARY KEY CHECK(id = 1), epoch INTEGER NOT NULL
      );
      INSERT OR IGNORE INTO auth_policy (id, epoch) VALUES (1, 0);
      CREATE TABLE IF NOT EXISTS auth_github (
        slot TEXT PRIMARY KEY CHECK(slot IN ('active','pending')), binding_key TEXT NOT NULL,
        client_id TEXT NOT NULL, client_secret TEXT NOT NULL, owner_id TEXT, login TEXT, expires_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS enroll_tokens (
        token TEXT PRIMARY KEY,
        expires_at INTEGER NOT NULL,
        used_at INTEGER
      );
    `);
    db.transaction(() => {
      const sessionCols = db.pragma("table_info(auth_sessions)") as { name: string }[];
      if (!sessionCols.some(column => column.name === "device_label")) {
        db.exec("ALTER TABLE auth_sessions ADD COLUMN device_label TEXT");
        db.exec("ALTER TABLE auth_sessions ADD COLUMN last_active_at INTEGER");
      }
      if (!sessionCols.some(column => column.name === "login_method")) {
        db.exec("ALTER TABLE auth_sessions ADD COLUMN login_method TEXT NOT NULL DEFAULT 'passkey'");
      }
    }).immediate();
    const enrollCols = (db.pragma("table_info(enroll_tokens)") as { name: string }[]).map(c => c.name);
    if (!enrollCols.includes("session_token")) db.transaction(() => {
      db.exec("ALTER TABLE enroll_tokens ADD COLUMN session_token TEXT");
      // Legacy grants did not record their issuer; they cannot be safely rebound.
      db.exec("DELETE FROM enroll_tokens");
    }).immediate();
    // Additive migrations preserve existing native sessions and task events.
    const taskCols = (db.pragma("table_info(tasks)") as { name: string }[]).map((c) => c.name);
    if (!taskCols.includes("pinky_check_ins_paused")) db.exec("ALTER TABLE tasks ADD COLUMN pinky_check_ins_paused INTEGER NOT NULL DEFAULT 0");
    if (!taskCols.includes("origin")) db.exec("ALTER TABLE tasks ADD COLUMN origin TEXT");
    if (!taskCols.includes("provider_title")) db.exec("ALTER TABLE tasks ADD COLUMN provider_title TEXT");
    if (!taskCols.includes("pinned_at")) db.exec("ALTER TABLE tasks ADD COLUMN pinned_at INTEGER");
    if (!taskCols.includes("skills_json")) db.exec("ALTER TABLE tasks ADD COLUMN skills_json TEXT");
    if (!taskCols.includes("session_control")) db.exec("ALTER TABLE tasks ADD COLUMN session_control TEXT");
    if (!taskCols.includes("pr_url")) {
      db.exec(`ALTER TABLE tasks ADD COLUMN pr_url TEXT`);
    }
    // Additive migration for the per-dispatch reasoning-effort selector.
    if (!taskCols.includes("effort")) {
      db.exec(`ALTER TABLE tasks ADD COLUMN effort TEXT`);
    }
    // Additive migration for the runner-daemon reattach high-water-mark: the
    // last stdout line seq durably persisted for the active turn.
    if (!taskCols.includes("last_raw_seq")) {
      db.exec(`ALTER TABLE tasks ADD COLUMN last_raw_seq INTEGER NOT NULL DEFAULT 0`);
    }
    // Additive migration for AskUserQuestion: the unanswered question (JSON) the
    // task is paused on while awaiting_input. NULL when there's nothing pending.
    if (!taskCols.includes("pending_input")) {
      db.exec(`ALTER TABLE tasks ADD COLUMN pending_input TEXT`);
    }
    // Additive migration for provider permission prompts: the unanswered
    // request is durable so the UI and daemon reattach can agree on what is
    // being approved.
    if (!taskCols.includes("pending_approval")) {
      db.exec(`ALTER TABLE tasks ADD COLUMN pending_approval TEXT`);
    }
    // Additive migration for multiple PRs per task: the full PrRef[] (JSON). The
    // legacy single pr_url column stays (kept = prs[0].url); pre-existing rows
    // synthesize their prs from it in rowToTask until the next PR event rewrites it.
    if (!taskCols.includes("pr_urls")) {
      db.exec(`ALTER TABLE tasks ADD COLUMN pr_urls TEXT`);
    }
    // Both Task writers update the same JSON. Maintain the retry candidates in their transaction,
    // including writes from an older binary after rollback. Backfill existing queues only once.
    db.transaction(() => {
      if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='ready_message_queues'").get()) return;
      const eligible = (state: string) => `coalesce(json_extract(${state}, '$.paused'), 0) = 0
        AND json_extract(${state}, '$.runId') IS NULL
        AND EXISTS (SELECT 1 FROM json_each(${state}, '$.messages') WHERE json_extract(value, '$.status') = 'queued')`;
      db.exec(`
        CREATE TABLE ready_message_queues (task_id TEXT PRIMARY KEY REFERENCES task_message_state(task_id) ON DELETE CASCADE);
        INSERT INTO ready_message_queues SELECT task_id FROM task_message_state WHERE ${eligible("state")};
        CREATE TRIGGER ready_message_insert AFTER INSERT ON task_message_state BEGIN
          INSERT OR IGNORE INTO ready_message_queues SELECT NEW.task_id WHERE ${eligible("NEW.state")};
        END;
        CREATE TRIGGER ready_message_update AFTER UPDATE OF state ON task_message_state BEGIN
          DELETE FROM ready_message_queues WHERE task_id=NEW.task_id;
          INSERT INTO ready_message_queues SELECT NEW.task_id WHERE ${eligible("NEW.state")};
        END;
      `);
    }).immediate();
    const attachmentCols = (db.pragma("table_info(attachments)") as { name: string }[]).map(c => c.name);
    for (const column of ["unused_since", "expired_at"]) {
      if (!attachmentCols.includes(column)) db.exec(`ALTER TABLE attachments ADD COLUMN ${column} INTEGER`);
    }
    const routineRunCols = (db.pragma("table_info(routine_runs)") as { name: string }[]).map(c => c.name);
    if (!routineRunCols.includes("result_json")) db.exec("ALTER TABLE routine_runs ADD COLUMN result_json TEXT");
    if (!routineRunCols.includes("dispatch_json")) db.exec("ALTER TABLE routine_runs ADD COLUMN dispatch_json TEXT");
    db.exec("CREATE INDEX IF NOT EXISTS idx_routine_dispatch ON routine_runs(id) WHERE dispatch_json IS NOT NULL");
    const routineCols = (db.pragma("table_info(routines)") as { name: string }[]).map((c) => c.name);
    if (!routineCols.includes("kind")) db.exec("ALTER TABLE routines ADD COLUMN kind TEXT NOT NULL DEFAULT 'agent'");
    if (!routineCols.includes("script_json")) db.exec("ALTER TABLE routines ADD COLUMN script_json TEXT");
    if (!routineCols.includes("effort")) {
      db.exec(`ALTER TABLE routines ADD COLUMN effort TEXT`);
    }
    // Additive migration for friendly schedule presets (every pre-existing row is
    // a raw-cron routine, i.e. "custom").
    if (!routineCols.includes("preset")) {
      db.exec(`ALTER TABLE routines ADD COLUMN preset TEXT NOT NULL DEFAULT 'custom'`);
    }
    db.exec("CREATE INDEX IF NOT EXISTS idx_routine_due ON routines(kind, next_run_at) WHERE enabled=1 AND preset!='manual' AND schedule!=''");
    // Additive migration for plain-folder repos (every pre-existing row is git).
    const repoCols = (db.pragma("table_info(repos)") as { name: string }[]).map((c) => c.name);
    if (!repoCols.includes("vcs")) {
      db.exec(`ALTER TABLE repos ADD COLUMN vcs TEXT NOT NULL DEFAULT 'git'`);
    }
  }
