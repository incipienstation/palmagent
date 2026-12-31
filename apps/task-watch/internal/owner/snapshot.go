package owner

import (
	"context"
	"database/sql"
)

// Prepare the fixed hot queries once per gateway. A DB statement can be
// reused on each pooled connection. Bind it to the current transaction so
// authorization, scope and data always share one committed snapshot.
const (
	usageRevisionSQL = "SELECT revision FROM task_usage_revision WHERE id=1"
	activeSessionSQL = "SELECT 1 FROM auth_sessions WHERE token=? AND expires_at>? AND created_at>? AND last_active_at>?"
	projectScopeSQL  = "SELECT origin IS NULL FROM tasks WHERE id=?"
	dirtySQL         = "SELECT 1 FROM conversation_dirty WHERE task_id=?"
	versionSQL       = "SELECT version FROM conversation_projection_version"
	eventHeadSQL     = "SELECT coalesce(max(seq),0) FROM events WHERE task_id=?"
	// Request bytes directly from SQLite. An empty BLOB can scan as nil, so
	// distinguish SQL NULL from malformed empty JSON in the query itself.
	detailsSQL = `SELECT e.seq,e.kind,CAST(e.payload_json AS BLOB),e.ts,t.agent,t.session_id
		FROM events e JOIN tasks t ON t.id=e.task_id
		WHERE e.task_id=? AND e.seq BETWEEN ? AND ? AND e.kind IN ('tool_call','tool_result') ORDER BY e.seq`
	stepsSQL = `SELECT revision,CAST(body_json AS BLOB) FROM conversation_rows
		WHERE task_id=? AND seq=? AND body_json IS NOT NULL`
	projectionHeadSQL = "SELECT cursor,activity FROM conversation_state WHERE task_id=?"
	transcriptSQL     = `SELECT seq,revision,CAST(wire_json AS BLOB),wire_json IS NULL FROM conversation_rows WHERE task_id=?`
	changesSQL        = transcriptSQL + ` AND revision>=? AND revision<=?
		AND (revision>? OR seq>?) ORDER BY revision,seq LIMIT ?`
	pageSQL = transcriptSQL + " AND seq<? AND wire_json IS NOT NULL ORDER BY seq DESC LIMIT ?"
)

type readStatements map[string]*sql.Stmt

func prepareReads(db *sql.DB) readStatements {
	prepared := readStatements{}
	for _, query := range []string{
		usageRevisionSQL, activeSessionSQL, projectScopeSQL, dirtySQL, versionSQL,
		eventHeadSQL, detailsSQL, stepsSQL, projectionHeadSQL, changesSQL, pageSQL,
	} {
		// A schema being repaired may be incomplete at startup. Execute a
		// missing statement normally on each request so it can recover.
		if stmt, err := db.Prepare(query); err == nil {
			prepared[query] = stmt
		}
	}
	return prepared
}
func (p readStatements) close() {
	for _, stmt := range p {
		stmt.Close()
	}
}

type snapshot struct {
	ctx      context.Context
	tx       *sql.Tx
	prepared readStatements
}

func (s *snapshot) row(query string, args ...any) *sql.Row {
	if stmt := s.prepared[query]; stmt != nil {
		return s.tx.StmtContext(s.ctx, stmt).QueryRowContext(s.ctx, args...)
	}
	return s.tx.QueryRowContext(s.ctx, query, args...)
}
func (s *snapshot) query(query string, args ...any) (*sql.Rows, error) {
	if stmt := s.prepared[query]; stmt != nil {
		return s.tx.StmtContext(s.ctx, stmt).QueryContext(s.ctx, args...)
	}
	return s.tx.QueryContext(s.ctx, query, args...)
}
func (s *snapshot) scalar(query string, args ...any) any {
	return scanScalar(s.row(query, args...))
}
func (s *snapshot) rows(query string, args ...any) []object {
	return scanRows(s.query(query, args...))
}
