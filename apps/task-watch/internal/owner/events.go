package owner

import "strings"

// Render before commit on the same connection as raw events and provider state.
func (o *Owner) appendEvents(id string, batch object) any {
	require(o.scalar("SELECT version FROM conversation_projection_version") == int64(7), "Incompatible conversation projection")
	previous := o.scalar("SELECT last_raw_seq FROM tasks WHERE id=?", id)
	require(previous != nil, "Missing Task")
	raw, now := batch["rawSeq"], batch["now"]
	assigned := []object{}
	if raw != nil && num(raw) <= num(previous) {
		return assigned
	}
	require(o.scalar("SELECT 1 FROM conversation_dirty WHERE task_id=?", id) == nil, "Conversation requires projection repair before append")
	cursor := o.head(id)
	session := obj(batch["session"])
	if session != nil {
		o.importSession(id, session)
	}
	events := list(batch["events"])
	if len(events) == 0 {
		if session == nil {
			o.update("UPDATE tasks SET last_raw_seq=coalesce(?,last_raw_seq),last_activity_at=? WHERE id=?", raw, now, id)
		}
		return assigned
	}
	if line := obj(batch["provider"]); line != nil {
		if batch := obj(line["text"]); batch != nil {
			ticket := obj(batch["ticket"])
			t := o.turns[id]
			if t == nil || ticket["taskId"] != id || num(ticket["generation"]) != t.generation || t.mismatch {
				return assigned
			}
			first := num(batch["first"])
			require(first > t.baseline && first > num(previous) && first+int64(len(events))-1 == num(raw), "Overlapping journal page")
			assigned = o.insertText(id, cursor, events)
			cursor += int64(len(events))
		} else {
			o.provider(id, line, obj(events[0]), now)
		}
	}
	if len(assigned) == 0 {
		for _, event := range events {
			cursor++
			e := obj(event)
			result := o.exec("INSERT INTO events(task_id,seq,kind,payload_json,ts) VALUES(?,?,?,?,?)", id, cursor, e["kind"], e["payload"], e["ts"])
			row, err := result.LastInsertId()
			check(err)
			var compact any
			if e["kind"] == "tool_call" || e["kind"] == "tool_result" {
				compact = o.scalar("SELECT payload_json FROM event_compact_payloads WHERE event_id=?", row)
			}
			assigned = append(assigned, object{"id": row, "seq": cursor, "compact": compact})
		}
	}
	if changes := list(session["changes"]); len(changes) != 0 {
		start := len(assigned) - len(changes)
		require(start >= 0, "Missing imported events")
		for i, change := range changes {
			item := obj(change)
			fragment := obj(item["fragment"])
			o.update(`INSERT INTO session_event_sources(event_id,task_id,source_id,text_start,text_end)
              VALUES (?,?,?,?,?) ON CONFLICT(task_id,source_id,text_end) DO UPDATE SET event_id=excluded.event_id
              WHERE event_id IS NULL AND text_start=excluded.text_start`,
				assigned[start+i]["id"], id, item["source"], fragment["start"], fragment["end"])
		}
	}
	o.render(id, cursor, batch, assigned)
	o.metadata(id, obj(batch["metadata"]))
	o.update("UPDATE tasks SET last_raw_seq=coalesce(?,last_raw_seq),last_activity_at=? WHERE id=?", raw, now, id)
	o.pending[len(o.pending)-1][id] = cursor
	for _, row := range assigned {
		delete(row, "compact")
	}
	return assigned
}

// Each raw text delta retains its own event and trigger effects. SQLite
// need not return rows in insertion order, so index receipts by sequence.
func (o *Owner) insertText(id string, base int64, events []any) []object {
	require(len(events) <= 256, "Text run exceeds a journal page")
	args := make([]any, 0, len(events)*4)
	for i, v := range events {
		e := obj(v)
		require(e["kind"] == "assistant_text", "Invalid text run")
		args = append(args, id, base+int64(i+1), e["payload"], e["ts"])
	}
	const values = "(?,?,'assistant_text',?,?)"
	sql := "INSERT INTO events(task_id,seq,kind,payload_json,ts) VALUES " + strings.Repeat(values+",", len(events)-1) + values + " RETURNING id,seq"
	rows := o.rows(sql, args...)
	require(len(rows) == len(events), "Incomplete text run")
	assigned := make([]object, len(rows))
	for _, r := range rows {
		assigned[num(r["seq"])-base-1] = r
	}
	return assigned
}

func (o *Owner) importSession(id string, session object) {
	for _, item := range list(session["changes"]) {
		m := obj(item)
		before := o.one("SELECT text_length length,text_hash hash FROM session_imports WHERE task_id=? AND source_id=?", id, m["source"])
		expected := obj(m["previous"])
		require((before == nil) == (expected == nil) && encode(before["length"]) == encode(expected["length"]) && before["hash"] == expected["hash"], "Session import prefix changed before commit")
		next := obj(m["next"])
		o.exec(`INSERT INTO session_imports(task_id,source_id,text_length,text_hash) VALUES(?,?,?,?)
   ON CONFLICT(task_id,source_id) DO UPDATE SET text_length=excluded.text_length,text_hash=excluded.text_hash`, id, m["source"], next["length"], next["hash"])
	}
	o.update("UPDATE tasks SET session_control=? WHERE id=?", session["control"], id)
}

func (o *Owner) metadata(id string, p object) {
	if pr := obj(p["prs"]); pr != nil {
		o.exec("INSERT INTO task_pr_evidence VALUES (?,?) ON CONFLICT(task_id) DO UPDATE SET state_json=excluded.state_json", id, pr["evidence"])
		o.update("UPDATE tasks SET pr_urls=?,pr_url=?,updated_at=coalesce(?,updated_at) WHERE id=?", pr["body"], pr["first"], pr["updatedAt"], id)
	}
	if usage := obj(p["context"]); usage != nil {
		o.exec("INSERT INTO task_context_usage VALUES (?,?) ON CONFLICT(task_id) DO UPDATE SET context_usage_json=excluded.context_usage_json", id, usage["body"])
	}
}

func (o *Owner) provider(id string, line, e object, now any) {
	row := o.one(`SELECT status,session_id,json_extract(pending_input,'$.requestId') question,
 json_extract(pending_approval,'$.requestId') approval FROM tasks WHERE id=?`, id)
	if sid := str(line["sessionId"]); sid != "" && sid != row["session_id"] {
		o.lifecycle([]any{object{"kind": "session", "taskId": id, "now": now, "sessionId": sid}})
	}
	status := str(row["status"])
	request := line["requestId"]
	switch e["kind"] {
	case "question":
		o.update("UPDATE tasks SET pending_input=? WHERE id=?", e["payload"], id)
		if status == "running" {
			status = "awaiting_input"
		}
	case "approval_request":
		if status != "running" {
			return
		}
		o.update("UPDATE tasks SET pending_approval=? WHERE id=?", e["payload"], id)
		status = "awaiting_approval"
	case "status":
		switch line["subtype"] {
		case "input_resolved", "answer":
			if request == nil || request != row["question"] {
				return
			}
			o.update("UPDATE tasks SET pending_input=NULL WHERE id=?", id)
			if status == "awaiting_input" {
				status = "running"
			}
		case "approval":
			// A provider may already have resolved this prompt or issued
			// another. Record delivery once, never clear a newer prompt.
			if request == nil || line["independent"] != true {
				return
			}
			payload := decode(str(e["payload"]))
			require(obj(payload["request"])["requestId"] == request, "Mismatched approval receipt")
			body := object{"request": payload["request"]}
			optional(body, "scope", payload["scope"])
			o.lifecycle([]any{object{"kind": "approval", "taskId": id, "body": encode(body), "decision": payload["decision"], "now": now}})
			fallthrough
		case "approval_resolved":
			if request == nil || request != row["approval"] {
				return
			}
			o.update("UPDATE tasks SET pending_approval=NULL WHERE id=?", id)
			if status == "awaiting_approval" {
				status = "running"
			}
		case "execution_queued", "execution_started":
			if line["independent"] != true || status == "cancelled" {
				return
			}
			status = "queued"
			if line["subtype"] == "execution_started" {
				status = "running"
			}
		case "message_delivered":
			if line["messageId"] != nil {
				o.queue(id, object{"kind": "delivered", "id": line["messageId"]})
			}
			return
		default:
			return
		}
	default:
		return
	}
	o.update("UPDATE tasks SET status=?,updated_at=? WHERE id=?", status, now, id)
}
