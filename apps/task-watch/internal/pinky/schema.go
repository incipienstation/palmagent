package pinky

// Keep the durable schema compatible with retained hosts from earlier releases.
var schemas = map[string]string{
	"jobs": `CREATE TABLE IF NOT EXISTS jobs (
        id TEXT PRIMARY KEY, room TEXT NOT NULL, execution TEXT NOT NULL UNIQUE,
        state TEXT NOT NULL, input TEXT NOT NULL, outcome TEXT, summary TEXT
      );
      CREATE TABLE IF NOT EXISTS review_policy (room TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS decisions (
        id TEXT PRIMARY KEY, job TEXT NOT NULL, request TEXT NOT NULL, prompt TEXT, posted INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS job_decisions ON decisions(job,request);
      CREATE INDEX IF NOT EXISTS pending_jobs ON jobs(state) WHERE state<>'done';`,
	"brain": `CREATE TABLE IF NOT EXISTS turns (
          room TEXT NOT NULL, id TEXT NOT NULL, event TEXT NOT NULL, outcome TEXT,
          enqueued INTEGER NOT NULL DEFAULT 0, delivered INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(room,id)
        );
        CREATE TABLE IF NOT EXISTS calls (
          room TEXT NOT NULL, id TEXT NOT NULL, step INTEGER NOT NULL, decision TEXT NOT NULL, result TEXT,
          PRIMARY KEY(room,id,step), FOREIGN KEY(room,id) REFERENCES turns(room,id)
        );`,
	"memory": `CREATE TABLE IF NOT EXISTS notes (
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
        );`,
}
