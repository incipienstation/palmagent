package owner

// A configured but unavailable default must not silently select a different
// identity. Profile availability is an observation from the provider adapter.
func planCreation(r object) object {
	var candidates []object
	agent := r["agent"]
	selected := r["selected"]
	if selected == nil {
		selected = r["defaultAccount"]
	}
	for _, raw := range list(r["accounts"]) {
		a := obj(raw)
		if a["agent"] == agent && a["enabled"] == true && (str(selected) == "" || a["id"] == selected) {
			candidates = append(candidates, a)
		}
	}
	if len(candidates) != 1 || candidates[0]["available"] != true {
		return nil
	}
	return object{"account": candidates[0], "isolate": r["isolate"] == true && r["vcs"] != "none"}
}

// Check an action before issuing an external provider command. Only the
// current session may act. An old answer cannot resume a newer question.
func inputAction(row, r object) string {
	status := str(row["status"])
	shared := row["owner"] == "shared"
	switch r["action"] {
	case "write":
		allow(row["compacting"] != int64(1), "Wait for context compaction to finish.")
		allow(status != "cancelled" && status != "archived", "This task is closed.")
		if r["account"] != nil {
			allow(row["account"] == r["account"], "The coding account changed. Review the destination and send again.")
		}
		allow(!shared || r["permission"] != true, "Change the shared session permissions in the local CLI.")
	case "steer":
		allow(!shared, "Use the message composer to send input to a shared session.")
		allow(row["compacting"] != int64(1), "Wait for context compaction to finish.")
		if r["handle"] == true {
			return "inject"
		}
		if status == "idle" || status == "failed" {
			return "followup"
		}
		return "noop"
	case "approve":
		if expected := obj(r["expected"]); expected != nil {
			allow(status == "awaiting_approval" && expected["id"] == row["approval"], "This approval request is no longer pending.")
		}
	case "answer":
		allow(status == "awaiting_input", "task is not awaiting input ("+status+")")
		allow(row["question"] != nil && obj(r["expected"])["id"] == row["question"], "no matching pending question to answer")
	}
	if shared {
		return "shared"
	}
	return "owned"
}

func (o *Owner) settleInput(id string, r object) any {
	row := o.one("SELECT status,pending_input,pending_approval,interrupted FROM tasks WHERE id=?", id)
	require(row != nil, "Missing Task")
	status := str(row["status"])
	now := r["now"]
	switch r["action"] {
	case "answer":
		if row["pending_input"] == nil || decode(str(row["pending_input"]))["requestId"] != r["requestId"] {
			return nil
		}
		if status == "awaiting_input" {
			status = "running"
		}
		o.update("UPDATE tasks SET pending_input=NULL WHERE id=?", id)
	case "approve":
		var expected any
		if row["pending_approval"] != nil {
			expected = decode(str(row["pending_approval"]))["requestId"]
		}
		allow(r["requestId"] == expected, "This approval request is no longer pending.")
		if status == "awaiting_approval" {
			status = "running"
		}
		o.lifecycle([]any{object{"kind": "approval", "taskId": id, "body": r["body"], "decision": r["decision"], "now": now}})
		o.update("UPDATE tasks SET pending_approval=NULL WHERE id=?", id)
	default:
		require(false, "Unknown input receipt")
	}
	o.lifecycle([]any{object{"kind": "status", "taskId": id, "status": status, "now": now, "interrupted": row["interrupted"]}})
	return status
}

func (o *Owner) finishTurn(id string, r object) string {
	status := "idle"
	if r["failed"] == true {
		status = "failed"
	}
	allow(o.scalar("SELECT 1 FROM tasks WHERE id=? AND status NOT IN ('archived','cancelled')", id) != nil, "This task is closed.")
	o.update("UPDATE tasks SET status=?,updated_at=?,pending_input=NULL,pending_approval=NULL WHERE id=?", status, r["now"], id)
	o.queue(id, object{"kind": "finish", "failed": r["failed"], "error": r["error"]})
	return status
}
