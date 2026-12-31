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
CREATE TABLE IF NOT EXISTS reply_capture_queue (
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  session_id TEXT,
  PRIMARY KEY(task_id, revision)
);
