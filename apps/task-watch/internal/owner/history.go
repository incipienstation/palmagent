package owner

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"slices"
	"strconv"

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
func checkItem(s string, seq, revision int64) {
	var item struct {
		Type                  string
		Key, EndSeq, Revision *int64
	}
	check(json.Unmarshal([]byte(s), &item))
	require(oneOf(item.Type, "message", "activity", "failure") &&
		item.Key != nil && *item.Key == seq && item.Revision != nil && *item.Revision == revision &&
		item.EndSeq != nil && safeCursor(*item.EndSeq), "Invalid projection item")
}

func stepKey(fields map[string]json.RawMessage) int64 {
	var step struct {
		Key         *int64
		Title       *string
		State, Kind string
		Description *string
	}
	check(json.Unmarshal([]byte(encode(fields)), &step))
	require(step.Key != nil && safeCursor(*step.Key) && step.Title != nil &&
		oneOf(step.Kind, "tool", "reasoning", "progress", "event") &&
		oneOf(step.State, "running", "completed", "error", "interrupted", "unknown") &&
		(fields["description"] == nil || step.Description != nil), "Invalid activity step")
	return *step.Key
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
func (g *gateway) readSnapshot(ctx context.Context, path string, q url.Values, admit func(*Owner) bool) (body []byte, err error) {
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
	conn, err := g.db.Conn(ctx)
	if err != nil {
		return nil, err
	}
	defer conn.Close()
	o := Owner{conn: conn, ctx: ctx}
	o.begin(true)
	defer func() { conn.ExecContext(context.Background(), "ROLLBACK") }()
	if admit != nil && !admit(&o) {
		return nil, nil
	}
	id := q.Get("taskId")
	var result object
	switch path {
	case "tasks":
		result = object{"tasks": o.projectTasks("", q.Get("status"))}
	case "task":
		if tasks := o.projectTasks(id, ""); len(tasks) == 1 {
			result = object{"task": tasks[0]}
		}
	case "routines", "routine", "runs":
		result, err = schedule.Read(ctx, conn, path, q.Get("routineId"))
		check(err)
	case "usage":
		return g.usage.read(&o), nil
	case "activity-details":
		cursor := o.head(id)
		from, end := param(q, "from", 1), min(cursor, param(q, "through", maxCursor))
		entries := []object{}
		for _, v := range o.rows(`SELECT e.seq,e.kind,e.payload_json,e.ts,t.agent,t.session_id
   FROM events e JOIN tasks t ON t.id=e.task_id WHERE e.task_id=? AND e.seq BETWEEN ? AND ? AND e.kind IN ('tool_call','tool_result') ORDER BY e.seq`, id, from, end) {
			checkAgent(v["agent"])
			require(safeCursor(num(v["seq"])), "Invalid activity cursor")
			event := object{"kind": v["kind"], "taskId": id, "agent": v["agent"], "ts": v["ts"], "payload": json.RawMessage(str(v["payload_json"]))}
			optional(event, "sessionId", v["session_id"])
			entries = append(entries, object{"seq": v["seq"], "event": event})
		}
		result = object{"events": entries, "from": from, "through": end, "cursor": cursor}
	default:
		require(o.scalar("SELECT 1 FROM conversation_dirty WHERE task_id=?", id) == nil, "Dirty projection")
		require(o.scalar("SELECT version FROM conversation_projection_version") == int64(7), "Incompatible conversation projection")
		if path == "transcript/steps" {
			result = o.steps(id, q)
		} else {
			result = o.transcript(id, q, path == "transcript/changes")
		}
	}
	if result == nil {
		return nil, nil
	}
	return encodeSnapshot(result), nil
}

func encodeSnapshot(result object) []byte {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	check(enc.Encode(result))
	return buf.Bytes()
}

func (o *Owner) steps(id string, q url.Values) object {
	row := o.one("SELECT revision,body_json FROM conversation_rows WHERE task_id=? AND seq=? AND body_json IS NOT NULL", id, param(q, "key", 0))
	if row == nil {
		return nil
	}
	require(safeCursor(num(row["revision"])), "Invalid steps cursor")
	var body struct {
		Type       string
		Operations []map[string]json.RawMessage
	}
	check(json.Unmarshal([]byte(str(row["body_json"])), &body))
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
	return object{"steps": steps, "nextAfter": next, "cursor": row["revision"]}
}
func (o *Owner) transcript(id string, q url.Values, changes bool) object {
	head := o.one("SELECT cursor,activity FROM conversation_state WHERE task_id=?", id)
	if head == nil {
		head = object{"cursor": 0, "activity": "working"}
	}
	cursor := num(head["cursor"])
	require(safeCursor(cursor) && oneOf(head["activity"], "idle", "working", "output", "blocked", "ended"), "Invalid projection head")
	after := param(q, "after", 0)
	end := max(after, min(cursor, param(q, "through", cursor)))
	var rows []object
	if changes {
		rows = o.rows(`SELECT seq,revision,wire_json FROM conversation_rows WHERE task_id=? AND revision>=? AND revision<=?
   AND (revision>? OR seq>?) ORDER BY revision,seq LIMIT ?`, id, after, end, after, param(q, "afterKey", maxCursor), pageItems+1)
	} else {
		rows = o.rows("SELECT seq,revision,wire_json FROM conversation_rows WHERE task_id=? AND seq<? AND wire_json IS NOT NULL ORDER BY seq DESC LIMIT ?", id, param(q, "before", maxCursor), pageItems+1)
	}
	items := []json.RawMessage{}
	budget := pageBytes - 1024
	for _, row := range rows {
		item := str(row["wire_json"])
		if changes {
			if row["wire_json"] == nil {
				item = "null"
			}
			item = `{"key":` + encode(row["seq"]) + `,"revision":` + encode(row["revision"]) + `,"item":` + item + "}"
		}
		if len(items) == pageItems || len(item) > budget {
			break
		}
		seq, revision := num(row["seq"]), num(row["revision"])
		require(safeCursor(seq) && safeCursor(revision), "Invalid projection cursor")
		if row["wire_json"] != nil {
			checkItem(str(row["wire_json"]), seq, revision)
		}
		items = append(items, json.RawMessage(item))
		budget -= len(item)
	}
	more := len(rows) > len(items)
	require(!more || len(items) > 0, "Projection item exceeds the page budget")
	response := object{"events": []any{}, "transcript": items}
	if changes {
		response["after"] = after
		response["through"] = end
		response["nextAfter"] = nil
		if more {
			last := rows[len(items)-1]
			response["nextAfter"] = last["revision"]
			response["nextKey"] = last["seq"]
		}
		if end == cursor {
			response["activity"] = head["activity"]
		}
	} else {
		slices.Reverse(items)
		response["cursor"] = cursor
		response["before"] = nil
		response["activity"] = head["activity"]
		if more {
			response["before"] = rows[len(items)-1]["seq"]
		}
	}
	return response
}
