CREATE TABLE IF NOT EXISTS executions (
  id TEXT PRIMARY KEY, taskId TEXT NOT NULL, protocol INTEGER NOT NULL,
  release TEXT NOT NULL, node TEXT NOT NULL, args TEXT NOT NULL,
  state TEXT NOT NULL, ownerKey TEXT NOT NULL, pid INTEGER, identity TEXT,
  question TEXT, lastSeq INTEGER NOT NULL DEFAULT 0, createdAt INTEGER NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS live_task ON executions(taskId) WHERE state IN ('queued','starting','running');
CREATE UNIQUE INDEX IF NOT EXISTS live_owner ON executions(ownerKey) WHERE state IN ('queued','starting','running');
CREATE INDEX IF NOT EXISTS execution_state ON executions(state);
CREATE TABLE IF NOT EXISTS events (execution TEXT NOT NULL, seq INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY(execution,seq));
CREATE TABLE IF NOT EXISTS commands (execution TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL, result TEXT NOT NULL, claimed INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(execution,id));
CREATE TABLE IF NOT EXISTS admission_settings (id INTEGER PRIMARY KEY CHECK(id=1), capacity INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS control_state (taskId TEXT PRIMARY KEY, body TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ephemeral_executions (execution TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS skill_inputs (execution TEXT PRIMARY KEY, body TEXT NOT NULL);
