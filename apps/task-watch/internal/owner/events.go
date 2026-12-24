package owner

// The display renderer runs synchronously on the other end of the private
// pipe. Returning an incomplete projection aborts the entire command.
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
		o.provider(id, line, obj(events[0]), now)
	}
	for _, event := range events {
		cursor++
		e := obj(event)
		result := o.exec("INSERT INTO events(task_id,seq,kind,payload_json,ts) VALUES(?,?,?,?,?)", id, cursor, e["kind"], e["payload"], e["ts"])
		row, err := result.LastInsertId()
		check(err)
		compact := o.scalar("SELECT payload_json FROM event_compact_payloads WHERE event_id=?", row)
		assigned = append(assigned, object{"id": row, "seq": cursor, "compact": compact})
	}
	check(o.send(object{"project": assigned}))
	response, err := o.input.ReadString('\n')
	check(err)
	o.project(id, cursor, decode(response))
	o.update("UPDATE tasks SET last_raw_seq=coalesce(?,last_raw_seq),last_activity_at=? WHERE id=?", raw, now, id)
	o.pending[len(o.pending)-1][id] = cursor
	for _, row := range assigned {
		delete(row, "compact")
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

func (o *Owner) project(id string, cursor int64, p object) {
	require(p["failed"] != true && num(p["cursor"]) == cursor && num(p["start"]) > 0 && num(p["start"]) <= cursor, "Projection does not cover the event batch")
	require(list(p["changes"]) != nil && p["log"] != nil && p["activity"] != nil, "Incomplete projection")
	for _, v := range list(p["changes"]) {
		m := obj(v)
		key, end := num(m["key"]), num(m["end"])
		require(key > 0 && key <= end && end <= cursor && num(m["revision"]) <= cursor && (m["body"] == nil) == (m["wire"] == nil), "Invalid conversation row in projection")
		o.exec(`INSERT INTO conversation_rows(task_id,seq,block_start,end_seq,revision,body_json,wire_json)
    VALUES (?,?,?,?,?,?,?) ON CONFLICT(task_id,seq) DO UPDATE SET block_start=excluded.block_start,
    end_seq=excluded.end_seq,revision=excluded.revision,body_json=excluded.body_json,wire_json=excluded.wire_json`,
			id, key, m["start"], end, m["revision"], m["body"], m["wire"])
	}
	o.exec(`INSERT INTO conversation_state(task_id,cursor,block_start,log_json,activity) VALUES(?,?,?,?,?)
 ON CONFLICT(task_id) DO UPDATE SET cursor=excluded.cursor,block_start=excluded.block_start,log_json=excluded.log_json,activity=excluded.activity`,
		id, cursor, p["start"], p["log"], p["activity"])
	o.exec("DELETE FROM conversation_dirty WHERE task_id=?", id)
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
