package owner

import (
	"encoding/json"
	"strings"
	"time"

	"palmagent/task-watch/internal/execution"
)

type journalEvent struct {
	TaskID, Kind, SessionID string
	Payload                 json.RawMessage
}

// Only controls without provider-specific normalization can be committed
// directly. Files, tool evidence, title changes and terminal observations
// still need the adapter. Preserve the original payload and UTF-16 escapes.
func classify(row execution.Entry, id, session string) (journalEvent, object) {
	var e journalEvent
	if json.Unmarshal([]byte(row.Body), &e) != nil || e.TaskID != id || len(e.Payload) == 0 ||
		e.SessionID != "" && e.SessionID != session {
		return journalEvent{}, nil
	}
	switch e.Kind {
	case "assistant_text":
		return e, nil
	case "question", "approval_request":
		return e, object{"independent": true}
	case "status":
		var payload struct {
			Subtype, RequestID, MessageID string
			ProviderTitle                 json.RawMessage
		}
		if json.Unmarshal(e.Payload, &payload) != nil || payload.ProviderTitle != nil ||
			!oneOf(payload.Subtype, "execution_queued", "execution_started", "input_resolved", "approval_resolved", "message_delivered") {
			break
		}
		// Only scalar status envelopes. Structured blocks need the image adapter.
		var fields map[string]json.RawMessage
		if json.Unmarshal(e.Payload, &fields) != nil {
			break
		}
		for _, value := range fields {
			if value[0] == '{' || value[0] == '[' {
				return journalEvent{}, nil
			}
		}
		line := object{"independent": true, "subtype": payload.Subtype}
		if payload.RequestID != "" {
			line["requestId"] = payload.RequestID
		}
		if payload.MessageID != "" {
			line["messageId"] = payload.MessageID
		}
		return e, line
	}
	return journalEvent{}, nil
}

// Release the journal snapshot before taking the product write lock. Never
// project past a callback that may replace a turn or change its session.
func (o *Owner) projectPage(page execution.Page, request object) any {
	project := obj(request["project"])
	id := page.TaskID
	t := o.turns[id]
	after := num(request["after"])
	if !o.ready || len(o.pending) != 0 || len(page.Rows) == 0 || t == nil || t.mismatch ||
		project["taskId"] != id || t.generation != num(project["generation"]) ||
		t.runID == "" || request["id"] != t.runID {
		return page
	}
	session := str(project["sessionId"])
	if after < t.baseline {
		// Replay still validates every journal sequence. Keep the evidence
		// callbacks (including failures and session changes), but don't
		// transfer or republish already projected text and simple controls.
		task := o.one("SELECT last_raw_seq,session_id FROM tasks WHERE id=? AND origin IS NULL", id)
		if task == nil || str(task["session_id"]) != session || num(task["last_raw_seq"]) != t.baseline {
			return page
		}
		through := after
		evidence := page.Rows[:0]
		for _, row := range page.Rows {
			if row.Seq > t.baseline {
				break
			}
			through = row.Seq
			if e, _ := classify(row, id, session); e.Kind == "" {
				evidence = append(evidence, row)
			}
		}
		page.Rows = evidence
		return struct {
			execution.Page
			ReplayedThrough int64 `json:"replayedThrough"`
		}{page, through}
	}
	now := time.Now().UnixMilli()
	events := make([]any, 0, len(page.Rows))
	details := project["details"] == true
	var line object
	for i, row := range page.Rows {
		e, control := classify(row, id, session)
		if e.Kind == "" {
			if len(events) > 0 {
				break
			}
			continue
		}
		if i != 0 && len(events) == 0 {
			page.Rows = page.Rows[:i]
			return page
		}
		if control != nil && i != 0 {
			break
		}
		raw := string(e.Payload)
		events = append(events, object{"kind": e.Kind, "payload": raw, "ts": now})
		if control != nil {
			line = control
			details = true
			break
		}
		details = details || strings.Contains(raw, "/") || strings.Contains(raw, `\u002f`) || strings.Contains(raw, `\u002F`)
	}
	if len(events) == 0 {
		return page
	}
	through := after + int64(len(events))
	batch := object{"events": events, "rawSeq": through, "now": now, "metadata": object{}, "provider": line}
	var assigned []object
	o.atomic(func() any {
		task := o.one("SELECT last_raw_seq,session_id FROM tasks WHERE id=? AND origin IS NULL", id)
		if task == nil || str(task["session_id"]) != session {
			return nil
		}
		require(num(task["last_raw_seq"]) == after, "Unexpected journal cursor")
		assigned = o.appendEvents(id, batch, line == nil)
		// The committed message is the authority for file and delivery
		// claims. Leave a durable reference before invoking any host I/O.
		if batch["links"] == true {
			revision := assigned[len(assigned)-1]["seq"]
			o.exec("INSERT INTO reply_capture_queue(task_id,revision,session_id) VALUES(?,?,?)", id, revision, task["session_id"])
		}
		return nil
	})
	if len(assigned) == 0 {
		return page
	}
	commit := object{"through": through, "ts": now}
	if batch["links"] == true {
		commit["capture"] = assigned[len(assigned)-1]["seq"]
	}
	if details {
		for i, row := range assigned {
			row["body"] = page.Rows[i].Body
		}
		commit["rows"] = assigned
	}
	// Return only the committed prefix. The caller schedules the next
	// bounded read immediately and resolves receipts only at the full head.
	page.Rows = page.Rows[:0]
	return struct {
		execution.Page
		Commit object `json:"commit"`
	}{page, commit}
}
