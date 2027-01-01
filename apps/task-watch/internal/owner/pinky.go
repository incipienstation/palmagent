package owner

// Legacy rooms keep their original database. New rooms run these same
// commands on a separate owner and never join the project event stream.
func (o *Owner) pinky(id string, c object) any {
	switch c["action"] {
	case "language":
		return o.scalar("SELECT language FROM pinky_preferences WHERE id=1")
	case "replyLanguage":
		return o.scalar("SELECT language FROM pinky_reply_language WHERE id=1")
	case "next":
		return o.scalar("SELECT min(due_at) FROM pinky_active_reminders")
	case "due", "reminders":
		query := "SELECT task_id AS id, endpoint, due_at AS at, reply_json, reminder_text FROM pinky_active_reminders WHERE "
		where, arg := "task_id=?", any(id)
		if c["action"] == "due" {
			where, arg = "due_at<=?", c["now"]
		}
		rows := o.rows(query+where+" ORDER BY due_at, task_id, source_key", arg)
		result := make([]object, 0, len(rows))
		for _, r := range rows {
			v := object{"at": r["at"]}
			if c["action"] == "due" {
				v["id"], v["endpoint"] = r["id"], r["endpoint"]
			}
			if r["reply_json"] != nil {
				v["replyTo"] = decode(str(r["reply_json"]))
			}
			if r["reminder_text"] != nil {
				v["text"] = r["reminder_text"]
			}
			result = append(result, v)
		}
		return result
	case "request":
		return o.one(`SELECT r.time_zone AS timeZone,r.endpoint,r.scheduled_at AS at,r.topic,
 e.ts AS sourceTs,json_extract(e.payload_json,'$.text') AS sourceText
 FROM pinky_reminder_requests r JOIN events e ON e.task_id=r.task_id AND e.seq=r.source_key
 WHERE r.task_id=? AND r.run_id=? AND r.source_key=? AND e.kind='status'
 AND json_extract(e.payload_json,'$.subtype') IN ('dispatch','followup','steer')`, id, c["run"], c["key"])
	case "runSource":
		return o.scalar("SELECT source_key FROM pinky_reminder_requests WHERE task_id=? AND run_id=? ORDER BY source_key LIMIT 1", id, c["run"])
	case "message":
		return o.scalar(`SELECT seq FROM events WHERE task_id=? AND kind='status'
 AND json_extract(payload_json,'$.subtype') IN ('dispatch','followup','steer')
 AND (? IS NULL OR json_extract(payload_json,'$.messageId')=?) ORDER BY seq DESC LIMIT 1`, id, c["message"], c["message"])
	}
	return o.atomic(func() any {
		if oneOf(c["action"], "set", "ack") {
			o.remindersChanged = true
		}
		switch c["action"] {
		case "setLanguage":
			sql := "INSERT INTO pinky_preferences (id,language) VALUES (1,?) ON CONFLICT(id) DO "
			if c["onlyIfUnset"] == true {
				sql += "NOTHING"
			} else {
				sql += "UPDATE SET language=excluded.language"
			}
			o.exec(sql, c["language"])
		case "remember":
			// A replay of an older turn cannot undo a correction or a deletion.
			return o.scalar(`INSERT INTO pinky_reply_language VALUES (1,?,?,?,?)
 ON CONFLICT(id) DO UPDATE SET language=excluded.language,source_ts=excluded.source_ts,
 source_room=excluded.source_room,source_key=excluded.source_key
 WHERE (excluded.source_ts,excluded.source_room,excluded.source_key) > (source_ts,source_room,source_key)
 OR ((excluded.source_ts,excluded.source_room,excluded.source_key) = (source_ts,source_room,source_key)
 AND excluded.language IS language) RETURNING 1`, c["language"], c["ts"], id, c["key"]) != nil
		case "binding":
			// The host checks live handles and account availability. Recheck
			// durable preconditions alongside the history boundary at commit.
			row := o.one(`SELECT t.status,t.session_control,
				coalesce(json_extract(t.session_control,'$.accountId'),'local-'||t.agent) AS account,
				json_extract(t.session_control,'$.owner') AS owner,q.state FROM tasks t
				LEFT JOIN task_message_state q ON q.task_id=t.id WHERE t.id=? AND t.origin='pinky'`, id)
			allow(row != nil && row["account"] == c["expectedAccount"], "The account changed. Reopen the picker.")
			allow(oneOf(row["status"], "idle", "failed"), "Finish or stop the current turn to switch.")
			allow(row["session_control"] == nil || row["owner"] == "palmagent", "Return this session to Pinky to switch.")
			allow(loadQueue(row["state"]).normalize() == 0, "Resolve queued or pending messages before switching.")
			control := decode(str(c["control"]))
			allow(num(obj(control["pinkySwitch"])["through"]) == o.head(id), "The conversation changed. Reopen the picker.")
			o.update(`UPDATE tasks SET agent=?,session_control=?,session_id=NULL,last_raw_seq=0,
 model=?,effort=?,permission=?,updated_at=? WHERE id=? AND origin='pinky' AND status IN ('idle','failed')`,
				c["agent"], c["control"], c["model"], c["effort"], c["permission"], c["now"], id)
			o.exec("INSERT INTO task_context_usage(task_id,context_usage_json) VALUES(?,NULL) ON CONFLICT(task_id) DO UPDATE SET context_usage_json=NULL", id)
		case "register":
			o.exec("DELETE FROM pinky_reminder_requests WHERE task_id=? AND run_id<>?", id, c["run"])
			o.exec("INSERT OR IGNORE INTO pinky_reminder_requests(task_id,run_id,source_key,time_zone,endpoint) VALUES (?,?,?,?,?)", id, c["run"], c["key"], c["timeZone"], c["endpoint"])
		case "scheduled":
			o.update("UPDATE pinky_reminder_requests SET scheduled_at=?,topic=? WHERE task_id=? AND run_id=? AND source_key=? AND scheduled_at IS NULL", c["at"], c["topic"], id, c["run"], c["key"])
		case "set":
			allow(o.scalar("SELECT 1 FROM tasks WHERE id=? AND origin='pinky' AND status NOT IN ('archived','cancelled')", id) != nil, "Choose an open Pinky thread.")
			at, reply := c["at"], obj(c["replyTo"])
			if reply != nil {
				if at == nil {
					o.exec("DELETE FROM pinky_message_reminders WHERE task_id=? AND source_key=?", id, reply["key"])
				} else {
					o.exec(`INSERT INTO pinky_message_reminders(task_id,source_key,reply_json,due_at,endpoint,reminder_text) VALUES(?,?,?,?,?,?)
 ON CONFLICT(task_id,source_key) DO UPDATE SET due_at=excluded.due_at,endpoint=excluded.endpoint,
 reminder_text=coalesce(excluded.reminder_text,pinky_message_reminders.reminder_text)`, id, reply["key"], encode(reply), at, c["endpoint"], c["text"])
				}
			} else if at == nil {
				o.exec("DELETE FROM pinky_reminders WHERE task_id=?", id)
			} else {
				o.exec(`INSERT INTO pinky_reminders(task_id,due_at,endpoint) VALUES(?,?,?)
 ON CONFLICT(task_id) DO UPDATE SET due_at=excluded.due_at,endpoint=excluded.endpoint,announced=0`, id, at, c["endpoint"])
			}
		case "ack":
			if c["key"] != nil {
				return o.scalar("DELETE FROM pinky_message_reminders WHERE task_id=? AND source_key=? AND due_at=? RETURNING 1", id, c["key"], c["at"]) != nil
			}
			return o.scalar("UPDATE pinky_reminders SET announced=1 WHERE task_id=? AND due_at=? AND announced=0 RETURNING 1", id, c["at"]) != nil
		default:
			require(false, "Unknown Pinky thread command")
		}
		return nil
	})
}
