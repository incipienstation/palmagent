package owner

import "errors"

func decide(row, r object) string {
	status := str(row["status"])
	action := r["action"]
	if expected := obj(r["expected"]); action == "stop" && expected != nil {
		allow(expected["id"] == row["run"], "The active turn changed. Review it before stopping.")
	}
	shared := row["owner"] == "shared"
	idle := status == "idle" || status == "failed"
	closed := status == "archived" || status == "cancelled"
	if action == "handoff" && (shared || row["owner"] == "local") {
		return "resumeCommand"
	}
	allow(!shared || r["connected"] == true, "The shared session is reconnecting. Your draft is preserved.")
	allow(shared || row["owner"] == nil || row["owner"] == "palmagent", "This session is controlled in a local shell. Dispatch it back after closing the local CLI.")
	switch action {
	case "write", "approve", "answer", "steer":
		return inputAction(row, r)
	case "stop":
		if shared {
			return "shared"
		}
		allow(!closed, "cannot stop a "+status+" task")
		if r["handle"] == true {
			return "interrupt"
		}
		if status == "queued" {
			return "dequeue"
		}
		return "pause"
	case "cancel":
		if shared {
			return "shared"
		}
		if closed {
			return "noop"
		}
		return "cancel"
	case "archive":
		allow(!shared || idle, "Stop the shared turn before archiving.")
		if status == "archived" {
			return "noop"
		}
		allow(row["compacting"] != int64(1), "Stop context compaction before archiving.")
		allow(r["handle"] != true, "cancel the active turn before archiving")
		return "archive"
	case "handoff":
		allow(r["handle"] != true && idle, "Stop the active turn and wait for it to finish before handing off")
		allow(str(row["session_id"]) != "", "This task has no native session yet")
		return "checkpoint"
	case "followup":
		if shared {
			return "shared"
		}
		allow(r["handle"] != true, "a turn is already active")
		allow(idle, "cannot follow up a "+status+" task")
		return "followup"
	}
	check(errors.New("Unknown Task action"))
	return ""
}

func (o *Owner) action(id string, r object) object {
	row := o.one(`SELECT status,interrupted,json_extract(session_control,'$.owner') owner,session_id,
 coalesce(json_extract(session_control,'$.accountId'),'local-'||agent) account,
 json_extract(pending_input,'$.requestId') question,json_extract(pending_approval,'$.requestId') approval,
 json_extract(q.state,'$.compaction.status')='running' compacting,json_extract(q.state,'$.runId') run
 FROM tasks t LEFT JOIN task_message_state q ON q.task_id=t.id WHERE t.id=?`, id)
	require(row != nil, "Missing Task")
	effect := decide(row, r)
	switch effect {
	case "pause", "interrupt", "dequeue", "cancel", "archive":
		o.queue(id, object{"kind": "pause"})
	}
	if effect == "dequeue" || effect == "cancel" && r["handle"] != true && row["compacting"] == int64(1) {
		o.queue(id, object{"kind": "stopWaiting"})
	}
	if status := map[string]string{"dequeue": "idle", "cancel": "cancelled", "archive": "archived"}[effect]; status != "" {
		o.lifecycle([]any{object{"kind": "status", "taskId": id, "status": status, "interrupted": effect == "dequeue" || row["interrupted"] == int64(1), "now": r["now"]}})
	}
	return object{"effect": effect}
}

func (o *Owner) shared(id string, r object) any {
	row := o.one(`SELECT t.status,t.interrupted,json_extract(q.state,'$.runId') run FROM tasks t
 LEFT JOIN task_message_state q ON q.task_id=t.id WHERE t.id=? AND json_extract(t.session_control,'$.owner')='shared'`, id)
	require(row != nil, "Shared Task disappeared")
	active := row["status"] != "idle" && row["status"] != "failed"
	running := r["running"] == true
	if !running && (r["sending"] == true || active && r["completed"] == nil) {
		return nil
	}
	status := "idle"
	switch {
	case r["question"] != nil:
		status = "awaiting_input"
	case r["approval"] != nil:
		status = "awaiting_approval"
	case running:
		status = "running"
	}
	interrupted := !running && r["completed"] != true && (r["completed"] == false || row["interrupted"] == int64(1))
	now := r["now"]
	o.lifecycle([]any{
		object{"kind": "pendingInput", "taskId": id, "body": r["question"], "now": now},
		object{"kind": "pendingApproval", "taskId": id, "body": r["approval"], "now": now},
		object{"kind": "status", "taskId": id, "status": status, "interrupted": interrupted, "now": now},
		object{"kind": "settings", "taskId": id, "model": r["model"], "effort": r["effort"], "permission": "managed", "now": now},
	})
	if running && row["run"] == nil {
		o.queue(id, object{"kind": "beginRun", "id": r["runId"]})
	}
	if !running && (active || row["run"] != nil) {
		o.queue(id, object{"kind": "finish", "failed": r["completed"] != true})
	}
	return object{"status": status, "interrupted": interrupted, "wasActive": active}
}
