package owner

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"unicode/utf8"

	"palmagent/task-watch/internal/schedule"
)

// Read a single committed projection. The renderer controls the exact wire
// representation. Check envelope fields but forward original display JSON.
const maxCursor int64 = 9007199254740991
const pageBytes = 256 * 1024
const pageItems = 30

func safeCursor(n int64) bool { return n >= 0 && n <= maxCursor }

// Mirror the public transcript schema before bypassing the feature listener.
// Leave provider-owned nested values opaque, including escaped JS code units.
func checkItem(wire []byte, seq, revision int64) {
	var item struct {
		Type                  string
		Key, EndSeq, Revision *int64
	}
	require(utf8.Valid(wire), "Invalid projection encoding")
	check(json.Unmarshal(wire, &item))
	require(oneOf(item.Type, "message", "activity", "failure") &&
		item.Key != nil && *item.Key == seq && item.Revision != nil && *item.Revision == revision &&
		item.EndSeq != nil && safeCursor(*item.EndSeq), "Invalid projection item")
}

func stepKey(fields map[string]json.RawMessage) int64 {
	// The parent decode already checked JSON syntax. Keep display strings and
	// extension fields in their original encoding, including escaped code units.
	isString := func(raw json.RawMessage) bool { return len(raw) > 0 && raw[0] == '"' }
	key, err := strconv.ParseInt(string(fields["key"]), 10, 64)
	check(err)
	var state, kind string
	check(json.Unmarshal(fields["kind"], &kind))
	check(json.Unmarshal(fields["state"], &state))
	require(safeCursor(key) && isString(fields["title"]) &&
		oneOf(kind, "tool", "reasoning", "progress", "event") &&
		oneOf(state, "running", "completed", "error", "interrupted", "unknown") &&
		(fields["description"] == nil || isString(fields["description"])), "Invalid activity step")
	return key
}

func param(q url.Values, key string, fallback int64) int64 {
	if !q.Has(key) {
		return fallback
	}
	value, err := strconv.ParseInt(q.Get(key), 10, 64)
	require(err == nil && value >= 0 && value <= maxCursor, "invalid cursor")
	return value
}

func (g *gateway) readTasks(mux *http.ServeMux) {
	for _, path := range []string{"transcript/page", "transcript/changes", "transcript/steps", "activity-details", "usage"} {
		mux.HandleFunc("GET /v1/tasks/"+path, func(w http.ResponseWriter, r *http.Request) {
			q := r.URL.Query()
			if path != "usage" && q.Get("taskId") == "" {
				http.Error(w, "missing task", 400)
				return
			}
			result, err := g.readSnapshot(r.Context(), path, q, nil)
			if err != nil {
				http.Error(w, "{}", 503)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			w.Header().Set("Cache-Control", "no-store")
			if result == nil {
				http.Error(w, "{}", 404)
				return
			}
			w.Write(result)
		})
	}
}
func (g *gateway) readSnapshot(ctx context.Context, path string, q url.Values, admit func(*snapshot) bool) (body []byte, err error) {
	defer func() {
		if failure := recover(); failure != nil {
			if e, ok := failure.(commandError); ok {
				err = e.error
				return
			}
			panic(failure)
		}
	}()
	// Queue usage requests before taking a connection. A cold aggregation
	// should occupy only one reader and never pin a waiting WAL snapshot.
	if path == "usage" {
		select {
		case g.usage.gate <- struct{}{}:
			defer func() { <-g.usage.gate }()
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
	tx, err := g.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	o := snapshot{ctx, tx, g.prepared}
	if admit != nil && !admit(&o) {
		return nil, nil
	}
	id := q.Get("taskId")
	var result object
	switch path {
	case "attachment":
		rows := o.rows("SELECT media_type mediaType,size,digest,expired_at expiredAt FROM attachments WHERE task_id=? AND id=?", id, q.Get("file"))
		if len(rows) == 0 {
			return encodeSnapshot(object{}), nil
		}
		return encodeSnapshot(rows[0]), nil
	case "stream":
		tasks := o.projectTasks(id, "")
		frame := tasksFrame{Type: "tasks", Tasks: tasks, Version: q.Get("version")}
		if id != "" {
			if len(tasks) != 1 {
				return nil, nil
			}
			through := num(o.scalar(eventHeadSQL, id))
			frame.HistoryThrough = &through
		}
		return encodeSnapshot(frame), nil
	case "tasks":
		result = object{"tasks": o.projectTasks("", q.Get("status"))}
	case "task":
		if tasks := o.projectTasks(id, ""); len(tasks) == 1 {
			result = object{"task": tasks[0]}
		}
	case "routines", "routine", "runs":
		result, err = schedule.Read(ctx, tx, path, q.Get("routineId"))
		check(err)
	case "usage":
		return g.usage.read(&o), nil
	case "activity-details":
		result = o.activityDetails(id, q)
	default:
		require(o.scalar(dirtySQL, id) == nil, "Dirty projection")
		require(o.scalar(versionSQL) == int64(7), "Incompatible conversation projection")
		if path == "transcript/steps" {
			result = o.steps(id, q)
		} else {
			return o.transcript(id, q, path == "transcript/changes"), nil
		}
	}
	if result == nil {
		return nil, nil
	}
	return encodeSnapshot(result), nil
}

func encodeSnapshot(result any) []byte {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	check(enc.Encode(result))
	return buf.Bytes()
}

func (o *snapshot) activityDetails(id string, q url.Values) object {
	type entry struct {
		Seq   int64 `json:"seq"`
		Event struct {
			Kind      string          `json:"kind"`
			TaskID    string          `json:"taskId"`
			Agent     string          `json:"agent"`
			SessionID *string         `json:"sessionId,omitempty"`
			Ts        int64           `json:"ts"`
			Payload   json.RawMessage `json:"payload"`
		} `json:"event"`
	}
	cursor := num(o.scalar(eventHeadSQL, id))
	from, end := param(q, "from", 1), min(cursor, param(q, "through", maxCursor))
	rows, err := o.query(detailsSQL, id, from, end)
	check(err)
	defer rows.Close()
	entries := []entry{}
	for rows.Next() {
		var e entry
		var raw []byte
		check(rows.Scan(&e.Seq, &e.Event.Kind, &raw, &e.Event.Ts, &e.Event.Agent, &e.Event.SessionID))
		checkAgent(e.Event.Agent)
		require(safeCursor(e.Seq), "Invalid activity cursor")
		require(len(raw) > 0, "Missing activity payload")
		e.Event.TaskID, e.Event.Payload = id, raw
		entries = append(entries, e)
	}
	check(rows.Err())
	return object{"events": entries, "from": from, "through": end, "cursor": cursor}
}

func (o *snapshot) steps(id string, q url.Values) object {
	var version int64
	var raw []byte
	err := o.row(stepsSQL, id, param(q, "key", 0)).Scan(&version, &raw)
	if err == sql.ErrNoRows {
		return nil
	}
	check(err)
	require(safeCursor(version), "Invalid steps cursor")
	var body struct {
		Type       string
		Operations []map[string]json.RawMessage
	}
	check(json.Unmarshal(raw, &body))
	type step struct {
		key  int64
		body map[string]json.RawMessage
	}
	entries := []step{}
	after := param(q, "after", 0)
	if body.Type == "activity" {
		for _, v := range body.Operations {
			key := stepKey(v)
			if key > after {
				delete(v, "members")
				entries = append(entries, step{key, v})
			}
		}
	}
	slices.SortStableFunc(entries, func(a, b step) int { return int(a.key - b.key) })
	steps := []any{}
	for _, entry := range entries[:min(len(entries), 50)] {
		steps = append(steps, entry.body)
	}
	var next any
	if len(entries) > 50 {
		next = entries[49].key
	}
	return object{"steps": steps, "nextAfter": next, "cursor": version}
}

// Keep only a page of validated display data. The change wrapper counts
// against the same byte budget as its item, including for tombstones.
type transcriptRow struct {
	seq, revision int64
	prefix        string
	wire          []byte
}

func (o *snapshot) transcript(id string, q url.Values, changes bool) []byte {
	var cursor int64
	var activity string
	err := o.row(projectionHeadSQL, id).Scan(&cursor, &activity)
	if err == sql.ErrNoRows {
		activity = "working"
	} else {
		check(err)
	}
	require(safeCursor(cursor) && oneOf(activity, "idle", "working", "output", "blocked", "ended"), "Invalid projection head")
	after := param(q, "after", 0)
	end := max(after, min(cursor, param(q, "through", cursor)))
	var rows *sql.Rows
	if changes {
		rows, err = o.query(changesSQL, id, after, end, after, param(q, "afterKey", maxCursor), pageItems+1)
	} else {
		rows, err = o.query(pageSQL, id, param(q, "before", maxCursor), pageItems+1)
	}
	check(err)
	defer rows.Close()
	items := make([]transcriptRow, 0, pageItems)
	size, more := 0, false
	for rows.Next() {
		if len(items) == pageItems {
			more = true
			break
		}
		var row transcriptRow
		var tombstone bool
		check(rows.Scan(&row.seq, &row.revision, &row.wire, &tombstone))
		if changes {
			if tombstone {
				row.wire = []byte("null")
			}
			row.prefix = `{"key":` + strconv.FormatInt(row.seq, 10) + `,"revision":` + strconv.FormatInt(row.revision, 10) + `,"item":`
		}
		n := len(row.wire)
		if changes {
			n += len(row.prefix) + 1
		}
		if size+n > pageBytes-1024 {
			more = true
			break
		}
		require(safeCursor(row.seq) && safeCursor(row.revision), "Invalid projection cursor")
		if !tombstone {
			checkItem(row.wire, row.seq, row.revision)
		}
		items = append(items, row)
		size += n
	}
	check(rows.Err())
	check(rows.Close())
	require(!more || len(items) > 0, "Projection item exceeds the page budget")
	response := object{"events": []any{}}
	if changes {
		response["after"] = after
		response["through"] = end
		response["nextAfter"] = nil
		if more {
			last := items[len(items)-1]
			response["nextAfter"] = last.revision
			response["nextKey"] = last.seq
		}
		if end == cursor {
			response["activity"] = activity
		}
	} else {
		response["cursor"] = cursor
		response["before"] = nil
		response["activity"] = activity
		if more {
			response["before"] = items[len(items)-1].seq
		}
		slices.Reverse(items)
	}
	// Encode metadata normally. Each non-null item has already been parsed by
	// checkItem. Copy it once without reformatting opaque provider JSON.
	meta, err := json.Marshal(response)
	check(err)
	out := make([]byte, 0, len(meta)+size+len(items)+20)
	out = append(out, meta[:len(meta)-1]...)
	out = append(out, `,"transcript":[`...)
	for i, item := range items {
		if i > 0 {
			out = append(out, ',')
		}
		out = append(out, item.prefix...)
		out = append(out, item.wire...)
		if changes {
			out = append(out, '}')
		}
	}
	return append(out, ']', '}', '\n')
}
