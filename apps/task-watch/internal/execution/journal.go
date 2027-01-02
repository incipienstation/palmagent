// Package execution owns retained invocations independently of the lifetime
// of the web coordinator. The journal is also readable by older hosts.
package execution

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"modernc.org/sqlite"
	"palmagent/task-watch/internal/pinky"
	"palmagent/task-watch/internal/schema"
	"palmagent/task-watch/internal/wire"
)

type Journal struct {
	directory string
	attempts  map[string]time.Time
	cancel    context.CancelFunc
	db        *sql.DB
	signals   *signals
	host      string
	assistant *pinky.Store
}
type request struct {
	Op, ID, TaskID, Release, Node        string
	Body, OwnerKey, Skills, MessageID    string
	Identity, CommandID, Result          string
	Expected, Session                    string
	Compact                              *string
	Ephemeral, Published, Explicit, Lost bool
	Now, Limit, PID, After               int64
	Events                               []string
	Receipts                             []string
	Pinky                                map[string]any
}
type failed struct{ error }

func check(err error) {
	if err != nil {
		panic(failed{err})
	}
}
func require(ok bool, message string) {
	if !ok {
		check(errors.New(message))
	}
}

type database interface {
	Exec(string, ...any) (sql.Result, error)
	QueryRow(string, ...any) *sql.Row
	Query(string, ...any) (*sql.Rows, error)
}

func exec(d database, q string, args ...any) int64 {
	r, err := d.Exec(q, args...)
	check(err)
	n, err := r.RowsAffected()
	check(err)
	return n
}
func exists(d database, q string, args ...any) bool {
	var v any
	err := d.QueryRow(q, args...).Scan(&v)
	if errors.Is(err, sql.ErrNoRows) {
		return false
	}
	check(err)
	return true
}
func ids(d database, q string, args ...any) []string {
	rows, err := d.Query(q, args...)
	check(err)
	defer rows.Close()
	out := []string{}
	for rows.Next() {
		var id string
		check(rows.Scan(&id))
		out = append(out, id)
	}
	check(rows.Err())
	return out
}
func encode(v any) string { b, err := json.Marshal(v); check(err); return string(b) }

// Open connects the existing API owner or an independent host to the
// shared v1 database. No Task lock or transaction passes to a host.
func Open(directory, host string, fd uintptr) (_ *Journal, err error) {
	path := filepath.Join(directory, "executions.sqlite")
	if !filepath.IsAbs(directory) {
		return nil, errors.New("absolute execution directory required")
	}
	for _, file := range []string{directory, path} {
		info, err := os.Lstat(file)
		if err != nil {
			return nil, err
		}
		if info.Mode().Perm()&0077 != 0 || info.Sys().(*syscall.Stat_t).Uid != uint32(os.Geteuid()) ||
			(file == directory && !info.IsDir()) || (file == path && !info.Mode().IsRegular()) {
			return nil, errors.New("invalid private journal")
		}
	}
	timeout := "busy_timeout(5000)"
	if host != "" {
		timeout = "busy_timeout(50)"
	}
	dsn := url.URL{Scheme: "file", Path: path, RawQuery: url.Values{"mode": {"rw"}, "_txlock": {"immediate"}, "_pragma": {"synchronous(FULL)", timeout}}.Encode()}
	db, err := sql.Open("sqlite", dsn.String())
	if err != nil {
		return nil, err
	}
	defer func() {
		if err != nil {
			db.Close()
		}
	}()
	db.SetMaxOpenConns(2)
	var version int
	if err = db.QueryRow("PRAGMA user_version").Scan(&version); err != nil {
		return nil, err
	}
	// A current journal can be reopened during a provider write. Only
	// an initial or pre-extension v1 database needs the write lock.
	var current bool
	if version == 1 && host == "" {
		err = db.QueryRow(`SELECT count(*)=10 FROM sqlite_schema WHERE
			(type='table' AND name IN ('executions','events','commands','admission_settings','control_state','ephemeral_executions','skill_inputs'))
			OR (type='index' AND name IN ('live_task','live_owner','execution_state'))`).Scan(&current)
		if err != nil {
			return nil, err
		}
	}
	if host == "" && (version == 0 || version == 1 && !current) {
		tx, e := db.Begin()
		if e != nil {
			return nil, e
		}
		defer tx.Rollback()
		if _, e = tx.Exec(schema.Journal); e != nil {
			return nil, e
		}
		if version == 0 {
			if _, e = tx.Exec("PRAGMA user_version=1"); e != nil {
				return nil, e
			}
		}
		if e = tx.Commit(); e != nil {
			return nil, e
		}
	} else if version != 1 {
		return nil, fmt.Errorf("unsupported execution protocol %d", version)
	}
	ctx, cancel := context.WithCancel(context.Background())

	signals, err := watch(ctx, db, path, host, fd)
	if err != nil {
		cancel()
		return nil, err
	}

	return &Journal{directory: directory, db: db, signals: signals, host: host, cancel: cancel}, nil
}
func (j *Journal) Close() {
	if j == nil {
		return
	}
	j.cancel()
	j.signals.close()
	j.assistant.Close()
	j.db.Close()
}
func Run(directory, host string) error {
	if host == "" {
		return errors.New("execution identity required")
	}
	j, err := Open(directory, host, 3)
	if err != nil {
		return err
	}
	defer j.Close()
	return wire.Serve(os.Stdin, os.Stdout, j.Reply)
}

func (j *Journal) Reply(line []byte) wire.Reply {
	var req request
	if err := json.Unmarshal(line, &req); err != nil {
		return wire.Reply{Error: err.Error()}
	}
	return j.execute(req)
}

// The retained host uses the same validation and transaction code without
// serializing each provider event into a second wire frame.
func (j *Journal) execute(req request) (r wire.Reply) {
	defer func() {
		if p := recover(); p != nil {
			f, ok := p.(failed)
			if !ok {
				panic(p)
			}
			r = wire.Reply{Error: f.Error()}
			if req.Op == "page" {
				r.Code = "JOURNAL_READ_FAILED"
			}
			var e *sqlite.Error
			if errors.As(f.error, &e) {
				switch {
				case e.Code()&255 == 5:
					r.Code = "SQLITE_BUSY"
				case e.Code() == 2067:
					r.Code = "SQLITE_CONSTRAINT_UNIQUE"
				}
			}
		}
	}()
	return wire.Reply{OK: true, Value: j.run(req)}
}

func (j *Journal) run(r request) any {
	// A retained host can finish its own work and admit the next waiting
	// invocation. A stale host must never mutate another invocation.
	if j.host != "" {
		switch r.Op {
		case "hello", "assistant", "admit", "launches":
		case "claim", "provider", "events", "pending", "settle", "finish", "background":
			require(r.ID == j.host, "Unexpected execution identity")
		default:
			check(errors.New("Expected coordinator command"))
		}
	}
	switch r.Op {
	case "assistant":
		require(j.host != "", "Expected a Pinky execution")
		if j.assistant == nil {
			var dir string
			check(j.db.QueryRow(`SELECT json_extract(args,'$.pinkyTool.directory') FROM executions
    WHERE id=? AND state='running' AND json_type(args,'$.pinkyTool.brain')='object'`, j.host).Scan(&dir))
			require(filepath.IsAbs(dir), "Missing Pinky state directory")
			j.assistant = pinky.New(filepath.Join(dir, "pinky"))
		}
		value, err := j.assistant.Handle(r.Pinky, false)
		check(err)
		return value
	case "launches":
		return j.launches(r.Limit)
	case "capacity":
		require(j.host == "" && r.Limit > 0, "invalid capacity")
		if exists(j.db, "SELECT 1 FROM admission_settings WHERE id=1 AND capacity=?", r.Limit) {
			return nil
		}
		exec(j.db, "INSERT INTO admission_settings VALUES (1,?) ON CONFLICT(id) DO UPDATE SET capacity=excluded.capacity WHERE capacity<>excluded.capacity", r.Limit)
		return nil
	case "saveControl":
		require(j.host == "", "expected execution coordinator")
		return j.saveControl(r.TaskID, r.Body)
	case "loadControl":
		var body *string
		check(j.db.QueryRow("SELECT (SELECT body FROM control_state WHERE taskId=?)", r.TaskID).Scan(&body))
		return body
	case "hello":
		return 1
	case "page":
		return j.page(r)
	case "pending":
		if !exists(j.db, "SELECT 1 FROM commands WHERE execution=? AND result='accepted' AND claimed=0 LIMIT 1", r.ID) {
			return []string{}
		}
	case "admit":
		if !exists(j.db, "SELECT 1 FROM executions WHERE state='queued' LIMIT 1") {
			return []string{}
		}
	}
	tx, err := j.db.Begin()
	check(err)
	defer tx.Rollback()
	var result any
	switch r.Op {
	case "reserve":
		result = reserve(tx, r)
	case "claim":
		if r.Compact != nil {
			launchInputs(tx)
			exec(tx, "INSERT OR IGNORE INTO launch_inputs SELECT id,args FROM executions WHERE id=? AND state='starting' AND pid IS NULL", r.ID)
		}
		claimed := exec(tx, "UPDATE executions SET state='running',pid=?,identity=?,args=coalesce(?,args) WHERE id=? AND state='starting' AND pid IS NULL", r.PID, r.Identity, r.Compact, r.ID) == 1
		if claimed {
			exec(tx, "CREATE TABLE IF NOT EXISTS file_input_hosts (execution TEXT PRIMARY KEY)")
			exec(tx, "INSERT INTO file_input_hosts VALUES (?)", r.ID)
		}
		result = claimed
	case "admit":
		var free int64
		check(tx.QueryRow("SELECT coalesce((SELECT capacity FROM admission_settings WHERE id=1),?) - count(*) FROM executions WHERE state IN ('starting','running')", r.Limit).Scan(&free))
		queued := ids(tx, "SELECT id FROM executions WHERE state='queued' ORDER BY rowid LIMIT ?", max(0, free))
		for _, id := range queued {
			exec(tx, "UPDATE executions SET state='starting' WHERE id=?", id)
		}
		result = queued
	case "background":
		require(exists(tx, `SELECT 1 FROM executions WHERE id=? AND state='running' AND taskId=?
			AND json_extract(args,'$.pinkyTool.runId')=?`, r.ID, r.TaskID, r.ID), "This Pinky execution is no longer active.")
		exec(tx, "CREATE TABLE IF NOT EXISTS pinky_background_receipts (execution TEXT PRIMARY KEY)")
		if exec(tx, "INSERT OR IGNORE INTO pinky_background_receipts VALUES (?)", r.ID) == 1 {
			appendEvent(tx, r.ID, status(r.TaskID, map[string]any{"subtype": "pinky_background", "runId": r.ID, "message": r.Body}))
		}
		result = map[string]bool{"recorded": true}
	case "provider":
		require(len(r.Events) > 0, "Empty provider batch")
		if len(r.Events) == 1 {
			var e struct{ TaskID, SessionID string }
			check(json.Unmarshal([]byte(r.Events[0]), &e))
			require(e.TaskID == r.TaskID && e.SessionID == r.Session, "Invalid provider identity")
		}
		message := ""
		if r.Session != "" && r.Expected != "" && r.Expected != r.Session {
			message = "Provider session identity changed; the invocation was stopped"
		} else if r.Session != "" && r.Expected == "" {
			if exec(tx, "UPDATE OR IGNORE executions SET ownerKey=? WHERE id=? AND state='running'", r.OwnerKey, r.ID) != 1 {
				message = "Provider session is already owned; the invocation was stopped"
			}
		}
		if message != "" {
			event := map[string]any{"taskId": r.TaskID, "kind": "error", "payload": map[string]string{"message": message}}
			if r.Expected != "" {
				event["sessionId"] = r.Expected
			}
			appendEvent(tx, r.ID, encode(event))
			appendEvent(tx, r.ID, status(r.TaskID, map[string]any{"subtype": "process_exit", "code": -1}))
		} else if len(r.Events) == 1 {
			appendEvent(tx, r.ID, r.Events[0])
		} else {
			appendText(tx, r)
		}
		result = message != ""
	case "events":
		require(len(r.Events) == 1, "Expected one execution event")
		result = appendEvent(tx, r.ID, r.Events[0])
	case "enqueue":
		result = enqueue(tx, r)
	case "pending":
		pending := ids(tx, "SELECT id FROM commands WHERE execution=? AND result='accepted' AND claimed=0 ORDER BY rowid", r.ID)
		for _, id := range pending {
			exec(tx, "UPDATE commands SET claimed=1 WHERE execution=? AND id=?", r.ID, id)
		}
		result = pending
	case "settle":
		settle(tx, r)
	case "eraseWorkerOutput":
		require(strings.HasPrefix(r.TaskID, "pinky-worker-"), "Expected worker identity")
		result = !exists(tx, "SELECT 1 FROM executions WHERE id=?", r.ID)
		if exists(tx, "SELECT 1 FROM executions WHERE id=? AND taskId=? AND state IN ('finished','lost')", r.ID, r.TaskID) {
			exec(tx, `UPDATE events SET body=json_set(body,'$.payload.text','')
        WHERE execution=? AND json_extract(body,'$.kind')='assistant_text'`, r.ID)
			exec(tx, `UPDATE events SET body=json_remove(body,'$.payload.result')
        WHERE execution=? AND json_extract(body,'$.kind')='result'`, r.ID)
			result = true
		}
	case "finish":
		finish(tx, r.ID, r.Lost)
	case "cancel", "lost":
		guard := "state IN ('queued','starting') AND pid IS NULL"
		args := []any{r.ID}
		if r.Op == "lost" {
			guard = "state='running' AND identity=? AND pid=?"
			args = append(args, r.Identity, r.PID)
		}
		var task string
		err := tx.QueryRow("SELECT taskId FROM executions WHERE id=? AND "+guard, args...).Scan(&task)
		if errors.Is(err, sql.ErrNoRows) {
			result = false
			break
		}
		check(err)
		appendEvent(tx, r.ID, status(task, map[string]any{"subtype": "process_exit", "code": -1}))
		finish(tx, r.ID, r.Op == "lost")
		result = true
	default:
		check(errors.New("unsupported execution command"))
	}
	check(tx.Commit())
	return result
}

func launchInputs(tx *sql.Tx) {
	exec(tx, "CREATE TABLE IF NOT EXISTS launch_inputs (execution TEXT PRIMARY KEY, body TEXT NOT NULL)")
}
func reserve(tx *sql.Tx, r request) string {
	var live, body string
	err := tx.QueryRow("SELECT id,args FROM executions WHERE taskId=? AND state IN ('queued','starting','running')", r.TaskID).Scan(&live, &body)
	if err == nil {
		if exists(tx, "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='launch_inputs'") {
			var full string
			if e := tx.QueryRow("SELECT body FROM launch_inputs WHERE execution=?", live).Scan(&full); e == nil {
				body = full
			} else if !errors.Is(e, sql.ErrNoRows) {
				check(e)
			}
		}
		var skills string
		check(tx.QueryRow("SELECT coalesce((SELECT body FROM skill_inputs WHERE execution=?),'')", live).Scan(&skills))
		require((!r.Explicit || r.ID == live) && r.MessageID != "" && body == r.Body && skills == r.Skills && r.Ephemeral == exists(tx, "SELECT 1 FROM ephemeral_executions WHERE execution=?", live), "An execution already owns this task")
		return live
	}
	if !errors.Is(err, sql.ErrNoRows) {
		check(err)
	}
	require(r.Compact == nil || r.Published, "Execution changed during file reservation")
	exec(tx, "INSERT INTO executions(id,taskId,protocol,release,node,args,state,ownerKey,createdAt) VALUES (?,?,1,?,?,coalesce(?,?),'queued',?,?)", r.ID, r.TaskID, r.Release, r.Node, r.Compact, r.Body, r.OwnerKey, r.Now)
	if r.Compact != nil {
		launchInputs(tx)
		exec(tx, "INSERT INTO launch_inputs VALUES (?,?)", r.ID, r.Body)
	}
	if r.Ephemeral {
		exec(tx, "INSERT INTO ephemeral_executions VALUES (?)", r.ID)
	}
	if r.Skills != "" {
		exec(tx, "INSERT INTO skill_inputs VALUES (?,?)", r.ID, r.Skills)
	}
	appendEvent(tx, r.ID, status(r.TaskID, map[string]any{"subtype": "execution_queued"}))
	return r.ID
}

func status(task string, payload any) string {
	return encode(map[string]any{"taskId": task, "kind": "status", "payload": payload})
}

// Reserve the complete contiguous text range with one cursor update. A
// malformed callback or insert failure rolls the entire range back.
func appendText(tx *sql.Tx, r request) {
	n := len(r.Events)
	require(n >= 2 && n <= 64, "Expected a bounded provider batch")
	var last int64
	check(tx.QueryRow("UPDATE executions SET lastSeq=lastSeq+? WHERE id=? AND state='running' AND taskId=? RETURNING lastSeq", n, r.ID, r.TaskID).Scan(&last))
	args := make([]any, 0, 3*n)
	for i, body := range r.Events {
		var e struct{ Kind, TaskID, SessionID string }
		check(json.Unmarshal([]byte(body), &e))
		require(e.Kind == "assistant_text" && e.TaskID == r.TaskID && e.SessionID == r.Session, "Mixed provider batch")
		args = append(args, r.ID, last-int64(n-i-1), body)
	}
	query := "INSERT INTO events(execution,seq,body) VALUES " + strings.Repeat("(?,?,?),", n-1) + "(?,?,?)"
	require(exec(tx, query, args...) == int64(n), "Incomplete provider batch")
}

func appendEvent(tx *sql.Tx, id, body string) int64 {
	var event struct {
		Kind, TaskID string
		Payload      json.RawMessage
	}
	check(json.Unmarshal([]byte(body), &event))
	var seq int64
	require(event.Kind != "" && event.TaskID != "", "Missing event identity")
	err := tx.QueryRow(`UPDATE executions SET lastSeq=lastSeq+1
		WHERE id=? AND taskId=? AND state IN ('queued','starting','running') RETURNING lastSeq`, id, event.TaskID).Scan(&seq)
	require(!errors.Is(err, sql.ErrNoRows), "Stale execution event")
	check(err)
	exec(tx, "INSERT INTO events VALUES (?,?,?)", id, seq, body)
	if event.Kind == "question" {
		exec(tx, "UPDATE executions SET question=? WHERE id=?", string(event.Payload), id)
	}
	if event.Kind == "status" {
		var detail struct{ Subtype, RequestID string }
		if json.Unmarshal(event.Payload, &detail) == nil && detail.Subtype == "input_resolved" {
			clearQuestion(tx, id, detail.RequestID)
		}
	}
	return seq
}
func clearQuestion(tx *sql.Tx, id, question string) {
	exec(tx, "UPDATE executions SET question=NULL WHERE id=? AND json_extract(question,'$.requestId')=?", id, question)
}
func finish(tx *sql.Tx, id string, lost bool) {
	state := "finished"
	if lost {
		state = "lost"
	}
	exec(tx, "UPDATE executions SET state=?,question=NULL WHERE id=? AND state IN ('queued','starting','running')", state, id)
	exec(tx, "UPDATE commands SET result='unknown' WHERE execution=? AND result='accepted'", id)
}

func enqueue(tx *sql.Tx, r request) string {
	var prior, result string
	err := tx.QueryRow("SELECT body,result FROM commands WHERE execution=? AND id=?", r.ID, r.CommandID).Scan(&prior, &result)
	if err == nil {
		require(prior == r.Body, "Command identity was reused with different content")
		return result
	}
	if !errors.Is(err, sql.ErrNoRows) {
		check(err)
	}
	var task, state string
	var question sql.NullString
	check(tx.QueryRow("SELECT taskId,state,json_extract(question,'$.requestId') FROM executions WHERE id=?", r.ID).Scan(&task, &state, &question))
	if state != "running" {
		return "rejected"
	}
	var cmd struct {
		Kind, RequestID string
		RecordReceipt   bool
		Answer          struct{ RequestID string }
	}
	check(json.Unmarshal([]byte(r.Body), &cmd))
	worker := strings.HasPrefix(task, "pinky-worker-")
	if cmd.Kind == "approve" && (worker || cmd.RecordReceipt) {
		if cmd.RequestID == "" || exists(tx, "SELECT 1 FROM commands WHERE execution=? AND json_extract(body,'$.kind')='approve' AND json_extract(body,'$.requestId')=? AND result!='rejected' LIMIT 1", r.ID, cmd.RequestID) {
			return "rejected"
		}
		if !worker {
			var active string
			check(tx.QueryRow(`SELECT coalesce((SELECT json_extract(body,'$.payload.requestId') FROM events WHERE execution=?
 AND json_extract(body,'$.kind')='approval_request' ORDER BY seq DESC LIMIT 1),'')`, r.ID).Scan(&active))
			if active != cmd.RequestID {
				return "rejected"
			}
		}
	}
	if cmd.Kind == "answer" {
		key := cmd.Answer.RequestID
		if !question.Valid || key != question.String {
			if !worker {
				return "rejected"
			}
			var latest string
			check(tx.QueryRow(`SELECT coalesce((SELECT json_extract(body,'$.kind') FROM events WHERE execution=?
    AND json_extract(body,'$.payload.requestId')=? AND (json_extract(body,'$.kind')='question'
    OR json_extract(body,'$.payload.subtype') IN ('answer','input_resolved')) ORDER BY seq DESC LIMIT 1),'')`, r.ID, key).Scan(&latest))
			if latest != "question" {
				return "rejected"
			}
		}
		if exists(tx, "SELECT 1 FROM commands WHERE execution=? AND json_extract(body,'$.kind')='answer' AND json_extract(body,'$.answer.requestId')=? AND result!='rejected' LIMIT 1", r.ID, key) {
			return "rejected"
		}
	}
	exec(tx, "INSERT INTO commands(execution,id,body,result) VALUES (?,?,?,'accepted')", r.ID, r.CommandID, r.Body)
	return "accepted"
}
func settle(tx *sql.Tx, r request) {
	require(r.Result == "delivered" || r.Result == "rejected" || r.Result == "unknown", "Invalid delivery result")
	if exec(tx, "UPDATE commands SET result=? WHERE execution=? AND id=? AND result='accepted' AND claimed=1", r.Result, r.ID, r.CommandID) == 0 || r.Result != "delivered" {
		return
	}
	var task, body string
	check(tx.QueryRow("SELECT e.taskId,c.body FROM commands c JOIN executions e ON e.id=c.execution WHERE c.execution=? AND c.id=?", r.ID, r.CommandID).Scan(&task, &body))
	var cmd struct {
		Kind, RequestID, Decision string
		Scope                     *string
		RecordReceipt             bool
		Answer                    map[string]json.RawMessage
	}
	check(json.Unmarshal([]byte(body), &cmd))
	switch cmd.Kind {
	case "approve":
		if strings.HasPrefix(task, "pinky-worker-") {
			appendEvent(tx, r.ID, status(task, map[string]any{"subtype": "approval_resolved", "requestId": cmd.RequestID}))
		} else if cmd.RecordReceipt {
			// Keep the decision and provider request attached to this exact
			// receipt, even if the web owner is replaced before the reply.
			var request string
			check(tx.QueryRow(`SELECT json_extract(body,'$.payload') FROM events WHERE execution=?
 AND json_extract(body,'$.kind')='approval_request' AND json_extract(body,'$.payload.requestId')=?
 ORDER BY seq DESC LIMIT 1`, r.ID, cmd.RequestID).Scan(&request))
			receipt := map[string]any{"subtype": "approval", "requestId": cmd.RequestID, "request": json.RawMessage(request), "decision": cmd.Decision}
			if cmd.Scope != nil {
				receipt["scope"] = *cmd.Scope
			}
			appendEvent(tx, r.ID, status(task, receipt))
		}
	case "answer":
		var key string
		check(json.Unmarshal(cmd.Answer["requestId"], &key))
		clearQuestion(tx, r.ID, key)
		cmd.Answer["subtype"] = json.RawMessage(`"answer"`)
		appendEvent(tx, r.ID, status(task, cmd.Answer))
	}
}

// An active host can hold the writer lock. Return immediately in that
// case so the adapter can durably stage the newest control file.
func (j *Journal) saveControl(id, body string) bool {
	ctx := context.Background()
	conn, err := j.db.Conn(ctx)
	check(err)
	defer conn.Close()
	_, err = conn.ExecContext(ctx, "PRAGMA busy_timeout=0")
	check(err)
	defer func() { _, err := conn.ExecContext(ctx, "PRAGMA busy_timeout=5000"); check(err) }()
	_, err = conn.ExecContext(ctx, "INSERT INTO control_state VALUES (?,?) ON CONFLICT(taskId) DO UPDATE SET body=excluded.body", id, body)
	var e *sqlite.Error
	if errors.As(err, &e) && e.Code()&255 == 5 {
		return false
	}
	check(err)
	return true
}
