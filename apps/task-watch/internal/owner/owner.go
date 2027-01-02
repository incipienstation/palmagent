// Package owner serializes Task commands on the coordinator's inherited lease.
// One connection owns all mutations. HTTP readers use separate read-only snapshots.
package owner

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"sync"
	"syscall"

	_ "modernc.org/sqlite"
	"palmagent/task-watch/internal/execution"
	"palmagent/task-watch/internal/notify"
	"palmagent/task-watch/internal/pinky"
	channel "palmagent/task-watch/internal/wire"
)

type object = map[string]any
type pending map[string]int64
type Owner struct {
	challenges, attempts map[string]object
	file                 string
	terminals            terminalGate
	sender               *notify.Sender
	writer               sync.Mutex
	ctx                  context.Context
	db                   *sql.DB
	conn                 *sql.Conn
	input                io.Reader
	output               io.Writer
	pending              []pending
	ready                bool
	recovery             *plan
	turns                map[string]*turn
	generation           int
	reminders            *Hub
	remindersChanged     bool
	pullsChanged         bool
	pulls                *Hub
	hub                  *Hub
	assistant            *pinky.Store
	journal              *execution.Journal
}

// commandError unwinds just the current command and its savepoint. Unexpected
// failures terminate the owner so the coordinator cannot continue on stale state.
type commandError struct{ error }

func check(err error) {
	if err != nil {
		panic(commandError{err})
	}
}
func require(ok bool, reason string) {
	if !ok {
		check(errors.New(reason))
	}
}
func encode(value any) string { b, err := json.Marshal(value); check(err); return string(b) }
func decode(s string) object {
	var v object
	check(json.Unmarshal([]byte(s), &v))
	require(v != nil, "Expected object")
	return v
}
func str(v any) string { s, _ := v.(string); return s }
func obj(v any) object { m, _ := v.(object); return m }
func list(v any) []any { items, _ := v.([]any); return items }
func num(v any) int64 {
	switch n := v.(type) {
	case int64:
		return n
	case float64:
		require(n == float64(int64(n)), "Expected integer")
		return int64(n)
	case int:
		return int64(n)
	}
	check(errors.New("Missing integer"))
	return 0
}

func Open(file string, lease *os.File, input io.Reader, output io.Writer) (*Owner, error) {
	if !filepath.IsAbs(file) || lease == nil {
		return nil, errors.New("absolute database and coordinator lease required")
	}
	fileInfo, err := os.Lstat(file)
	if err != nil || !fileInfo.Mode().IsRegular() {
		return nil, errors.New("expected a regular product database")
	}
	held, err := lease.Stat()
	if err != nil {
		return nil, err
	}
	target, err := os.Lstat(filepath.Join(filepath.Dir(file), "runtime.lock"))
	if err != nil {
		return nil, err
	}
	if !target.Mode().IsRegular() || !os.SameFile(target, held) || held.Sys().(*syscall.Stat_t).Uid != uint32(os.Geteuid()) {
		return nil, errors.New("invalid runtime lock")
	}
	if err = syscall.Flock(int(lease.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); err != nil {
		return nil, err
	}
	db, err := database(file, false)
	if err != nil {
		return nil, err
	}
	conn, err := db.Conn(context.Background())
	if err != nil {
		db.Close()
		return nil, err
	}
	var state *pinky.Store
	if filepath.Base(file) == "threads.sqlite" {
		state = pinky.New(filepath.Dir(file))
	}
	return &Owner{file: file, assistant: state, ctx: context.Background(), db: db, conn: conn, input: input, output: output, turns: map[string]*turn{}, hub: NewHub(), pulls: NewHub(), reminders: NewHub()}, nil
}

func database(path string, readOnly bool) (*sql.DB, error) {
	dsn := url.URL{Scheme: "file", Path: path}
	q := url.Values{"mode": {"rw"}, "_pragma": {"foreign_keys(1)", "busy_timeout(5000)"}}
	if readOnly {
		q.Set("mode", "ro")
	} else {
		q.Add("_pragma", "synchronous(NORMAL)")
	}
	dsn.RawQuery = q.Encode()
	db, err := sql.Open("sqlite", dsn.String())
	if err == nil {
		const poolSize = 4
		db.SetMaxOpenConns(poolSize)
		if readOnly {
			// Keep the whole reader pool warm between concurrent page requests.
			db.SetMaxIdleConns(poolSize)
		}
	}
	return db, err
}
func (o *Owner) Close() {
	o.sender.Close()
	o.assistant.Close()
	o.journal.Close()
	if len(o.pending) > 0 {
		o.conn.ExecContext(context.Background(), "ROLLBACK")
	}
	o.conn.Close()
	o.db.Close()
}
func (o *Owner) exec(query string, args ...any) sql.Result {
	result, err := o.conn.ExecContext(o.ctx, query, args...)
	check(err)
	return result
}
func (o *Owner) update(query string, args ...any) {
	count, err := o.exec(query, args...).RowsAffected()
	check(err)
	require(count == 1, "Task disappeared during lifecycle change")
}
func (o *Owner) rows(query string, args ...any) []object {
	return scanRows(o.conn.QueryContext(o.ctx, query, args...))
}
func scanRows(rows *sql.Rows, err error) []object {
	check(err)
	defer rows.Close()
	names, err := rows.Columns()
	check(err)
	out := []object{}
	for rows.Next() {
		vals := make([]any, len(names))
		refs := make([]any, len(names))
		for i := range vals {
			refs[i] = &vals[i]
		}
		check(rows.Scan(refs...))
		m := object{}
		for i, key := range names {
			m[key] = vals[i]
		}
		out = append(out, m)
	}
	check(rows.Err())
	return out
}
func (o *Owner) one(query string, args ...any) object {
	rows := o.rows(query, args...)
	if len(rows) == 0 {
		return nil
	}
	return rows[0]
}
func (o *Owner) scalar(query string, args ...any) any {
	return scanScalar(o.conn.QueryRowContext(o.ctx, query, args...))
}
func scanScalar(row *sql.Row) any {
	var value any
	err := row.Scan(&value)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	check(err)
	return value
}

func (o *Owner) begin(read bool) {
	switch {
	case len(o.pending) > 0:
		o.exec("SAVEPOINT task_group")
	case read:
		o.exec("BEGIN DEFERRED")
	default:
		o.exec("BEGIN IMMEDIATE")
	}
	o.pending = append(o.pending, pending{})
}
func (o *Owner) finish(commit bool) {
	n := len(o.pending)
	require(n > 0, "Missing Task transaction")
	batch := o.pending[n-1]
	if n == 1 {
		if commit {
			o.exec("COMMIT")
		} else {
			o.exec("ROLLBACK")
		}
	} else {
		if !commit {
			o.exec("ROLLBACK TO task_group")
		}
		o.exec("RELEASE task_group")
	}
	o.pending = o.pending[:n-1]
	// A savepoint may belong to a larger command. Always reread after the
	// outer transaction ends, even if a nested write was rolled back.
	if n == 1 && o.pullsChanged {
		o.pullsChanged = false
		if o.pulls != nil {
			o.pulls.Publish("pulls", 1)
		}
	}
	if n == 1 && o.remindersChanged {
		o.remindersChanged = false
		o.reminders.Publish("deadline", 1)
	}
	if commit {
		for task, seq := range batch {
			if n > 1 {
				o.pending[n-2][task] = seq
			} else {
				o.hub.Publish(task, seq)
			}
		}
	}
}
func (o *Owner) atomic(fn func() any) any {
	o.begin(false)
	complete := false
	defer func() {
		if !complete {
			o.finish(false)
		}
	}()
	value := fn()
	o.finish(true)
	complete = true
	return value
}

func (o *Owner) reply(line string) (reply object) {
	o.writer.Lock()
	defer o.writer.Unlock()
	var command object
	defer func() {
		if failure := recover(); failure != nil {
			if err, ok := failure.(commandError); ok {
				reply = object{"ok": false, "error": err.Error()}
				return
			}
			if conflict, ok := failure.(conflict); ok {
				if oneOf(command["kind"], "queue", "taskAction", "editTask", "settleInput", "pinky") {
					reply = object{"ok": true, "value": object{"conflict": string(conflict)}}
				} else {
					reply = object{"ok": false, "error": string(conflict)}
				}
				return
			}
			panic(failure)
		}
	}()
	command = decode(line)
	return object{"ok": true, "value": o.handle(command)}
}
func (o *Owner) Run() error {
	return channel.Serve(o.input, o.output, func(line []byte) object { return o.reply(string(line)) })
}
func (o *Owner) handle(c object) any {
	k, id := str(c["kind"]), str(c["taskId"])
	switch k {
	case "terminalTicket":
		require(o.ready, "Terminal before Task recovery")
		return o.terminals.issue(c)
	case "push":
		require(o.ready || c["keyPath"] != nil, "Push before Task recovery")
		return o.push(c)
	case "bootstrap":
		return o.bootstrap()
	case "openJournal":
		require(o.journal == nil && o.assistant == nil, "Expected the project coordinator")
		var err error
		o.journal, err = execution.Open(str(c["directory"]), "", 4)
		check(err)
		return nil
	case "journal":
		// Reattachment consults the journal before Task recovery is complete.
		// Journal commits are independent of the product transaction.
		require(o.journal != nil, "Missing execution journal")
		request := obj(c["request"])
		reply := o.journal.Reply([]byte(encode(request)))
		if page, ok := reply.Value.(execution.Page); ok && request["project"] != nil {
			reply.Value = o.projectPage(page, request)
		}
		return reply
	case "pinky":
		// Hydration and reattachment may read reminder and source identities.
		// Keep all mutations behind the recovery commit.
		if c["action"] == "reminders" || o.recovery != nil && oneOf(c["action"], "message", "runSource") {
			return o.pinky(id, c)
		}
	case "plan":
		return o.prepare(list(c["live"]), c["legacy"] == true)
	case "recover":
		return o.recover(c)
	case "track", "end":
		return o.turn(c)
	}
	require(o.ready, "Task recovery has not committed")
	switch k {
	case "assistant":
		require(o.assistant != nil, "Expected the Pinky owner")
		value, err := o.assistant.Handle(obj(c["request"]), true)
		check(err)
		return value
	case "taskTransaction":
		switch c["action"] {
		case "begin", "beginRead":
			o.begin(c["action"] == "beginRead")
		case "commit", "rollback":
			o.finish(c["action"] == "commit")
		default:
			check(errors.New("Invalid transaction action"))
		}
		return nil
	case "replyCaptures":
		return o.rows("SELECT task_id AS taskId,revision,session_id AS sessionId FROM reply_capture_queue ORDER BY task_id,revision")
	case "captured":
		o.exec("DELETE FROM reply_capture_queue WHERE task_id=? AND revision=?", id, c["revision"])
		return nil
	case "auth":
		return o.auth(c)
	case "pinky":
		return o.pinky(id, c)
	case "queue":
		op := parseQueueJSON(str(c["operation"]))
		if op["kind"] == "receipt" {
			q := loadQueue(o.scalar("SELECT state FROM task_message_state WHERE task_id=?", id))
			reply := object{"changed": false, "runId": q.state["runId"]}
			if q.submitted(op) {
				reply["receipt"] = q.snapshot()
			}
			return reply
		}
		return o.atomic(func() any { return o.queue(id, op) })
	case "readyAt":
		q := loadQueue(o.scalar("SELECT state FROM task_message_state WHERE task_id=?", id))
		return q.readyAt(num(c["now"]))
	case "observe":
		return o.turn(c)
	case "planCreation":
		return planCreation(c)
	case "creation":
		v := o.scalar("SELECT repo_id=? AND agent=? AND prompt=? FROM tasks WHERE id=?", c["repo"], c["agent"], c["prompt"], c["id"])
		if v == nil {
			return nil
		}
		return v == int64(1)
	case "records":
		return o.records(id, obj(c["query"]))
	case "files":
		return o.files(obj(c["command"]))
	case "discoveredRepoIds":
		return o.discover(c["paths"])
	case "subscription":
		return o.subscription(obj(c["operation"]))
	}
	return o.atomic(func() any {
		switch k {
		case "settleInput":
			return o.settleInput(id, c)
		case "finishTurn":
			return o.finishTurn(id, c)
		case "create":
			row := decode(str(c["row"]))
			o.create(row)
			if payload := str(c["dispatch"]); payload != "" {
				require(row["status"] == "queued" && decode(payload)["subtype"] == "dispatch", "Invalid first Task event")
				now := row["created_at"]
				return o.appendEvents(str(row["id"]), object{
					"metadata": object{}, "now": now,
					"events": []any{object{"kind": "status", "payload": payload, "ts": now}},
				}, false)[0]
			}
		case "editTask":
			return o.editTask(id, c)
		case "lifecycle":
			return o.lifecycle(list(c["changes"]))
		case "spaceCatalog":
			return o.catalog(obj(c["mutation"]))
		case "append":
			return o.appendEvents(id, c, false)
		case "start":
			o.queue(id, object{"kind": "startingRuntime", "runId": c["runId"], "now": c["now"]})
		case "taskAction":
			return o.action(str(c["id"]), obj(c["request"]))
		case "sharedSnapshot":
			return o.shared(id, obj(c["observation"]))
		default:
			check(fmt.Errorf("unknown Task command %q", k))
		}
		return nil
	})
}
