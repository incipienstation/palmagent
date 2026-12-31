package owner

import (
	"encoding/json"
	"strings"

	"palmagent/task-watch/internal/schema"
)

// Bootstrap is the first command on the inherited lease. A failed legacy
// upgrade must leave all columns, queue triggers and data markers unchanged.
func (o *Owner) bootstrap() any {
	require(!o.ready && o.recovery == nil && len(o.pending) == 0, "Cannot migrate a running Task owner")
	return o.atomic(func() any {
		o.exec(schema.Product)
		var columns map[string][]string
		check(json.Unmarshal(schema.Columns, &columns))
		for table, definitions := range columns {
			existing := map[string]bool{}
			for _, row := range o.rows("PRAGMA table_info(" + table + ")") {
				existing[str(row["name"])] = true
			}
			for _, def := range definitions {
				name, _, _ := strings.Cut(def, " ")
				if existing[name] {
					continue
				}
				o.exec("ALTER TABLE " + table + " ADD COLUMN " + def)
				// Grants created before issuer tracking cannot be rebound.
				if table == "enroll_tokens" && name == "session_token" {
					o.exec("DELETE FROM enroll_tokens")
				}
			}
		}
		if o.scalar("SELECT 1 FROM sqlite_master WHERE type='table' AND name='ready_message_queues'") == nil {
			o.exec(schema.Queues)
		}
		if o.assistant != nil {
			o.exec("INSERT OR IGNORE INTO repos(id,name,path,vcs,default_base_ref,created_at) VALUES('pinky-global','Pinky','','none','',0)")
		}
		o.exec("CREATE INDEX IF NOT EXISTS idx_routine_dispatch ON routine_runs(id) WHERE dispatch_json IS NOT NULL")
		o.exec("CREATE INDEX IF NOT EXISTS idx_routine_due ON routines(kind, next_run_at) WHERE enabled=1 AND preset!='manual' AND schedule!=''")
		o.exec("CREATE TABLE IF NOT EXISTS data_migrations (name TEXT PRIMARY KEY)")
		const marker = "event-turn-result-missing-v1"
		if o.scalar("SELECT 1 FROM data_migrations WHERE name=?", marker) == nil {
			o.exec(`UPDATE events SET payload_json=json_set(payload_json,'$.code','turn_result_missing')
				WHERE kind='error' AND task_id IN (SELECT id FROM tasks WHERE agent='codex')
				AND CASE WHEN json_valid(payload_json) THEN json_type(payload_json)='object'
				AND json_type(payload_json,'$.code') IS NULL
				AND json_extract(payload_json,'$.message')='Codex exited before a terminal turn result.' ELSE 0 END`)
			o.exec("INSERT INTO data_migrations(name) VALUES(?)", marker)
		}
		return nil
	})
}
