package owner

import (
	"errors"
	"slices"
)

type plan struct {
	attach, reset []string
	retained      map[string]bool
}

func (o *Owner) prepare(live []any, legacy bool) any {
	require(!o.ready && o.recovery == nil, "Recovery already started")
	p := &plan{[]string{}, []string{}, make(map[string]bool)}
	online := map[string]bool{}
	for _, v := range live {
		online[str(v)] = true
	}
	rows := o.rows(`SELECT t.id,t.status,t.session_control,coalesce(
 (json_extract(q.state,'$.creationReserved')=1 AND json_extract(q.state,'$.revision')=0 AND json_extract(q.state,'$.runId') IS NULL)
 OR (json_extract(q.state,'$.executionId')=json_extract(q.state,'$.runId') AND json_extract(q.state,'$.runtimeStarted')=0),0) waiting
 FROM tasks t LEFT JOIN task_message_state q ON q.task_id=t.id ORDER BY t.id`)
	for _, r := range rows {
		id := str(r["id"])
		if r["session_control"] != nil {
			switch decode(str(r["session_control"]))["owner"] {
			case "shared":
				p.retained[id] = true
				continue
			case "palmagent", "local", "returning":
			default:
				check(errors.New("Invalid Task session control"))
			}
		}
		switch r["status"] {
		case "idle", "archived", "failed":
			continue
		case "running", "queued", "awaiting_input", "awaiting_approval", "cancelled":
		default:
			check(errors.New("Unknown Task status"))
		}
		if r["waiting"] == int64(0) && online[id] && (!legacy || r["status"] != "queued" && r["status"] != "cancelled") {
			p.attach = append(p.attach, id)
			p.retained[id] = true
		} else if r["status"] != "cancelled" {
			require(legacy || r["waiting"] == int64(1), "An in-flight task has no execution identity; refusing automatic recovery")
			p.reset = append(p.reset, id)
		}
	}
	o.recovery = p
	return p.attach
}
func (o *Owner) recover(c object) any {
	p := o.recovery
	require(p != nil, "No pending recovery")
	require(encode(p.attach) == encode(c["attached"]), "Execution attachments changed during recovery")
	orphaned := map[string]string{}
	o.atomic(func() any {
		for _, id := range p.reset {
			if run, ok := o.scalar("SELECT json_extract(q.state,'$.runId') FROM task_message_state q JOIN tasks t ON q.task_id=t.id WHERE q.task_id=? AND t.origin='pinky'", id).(string); ok {
				orphaned[id] = run
			}
			o.update(`UPDATE tasks SET status='idle',interrupted=1,pending_input=NULL,pending_approval=NULL,updated_at=?
    WHERE id=? AND status IN ('running','queued','awaiting_approval','awaiting_input')`, c["now"], id)
		}
		for _, r := range o.rows("SELECT task_id FROM task_message_state ORDER BY task_id") {
			id := str(r["task_id"])
			o.queue(id, object{"kind": "recover", "live": p.retained[id]})
		}
		return nil
	})
	o.ready = true
	o.recovery = nil
	receipt := object{"reattached": p.attach, "recovered": p.reset}
	if len(orphaned) > 0 {
		receipt["interruptedRuns"] = orphaned
	}
	return receipt
}

type turn struct {
	runID                       string
	generation, baseline        int64
	mismatch, errored, abnormal bool
	result, message             any
}

func (o *Owner) turn(c object) any {
	if c["kind"] == "track" {
		id := str(c["taskId"])
		require(o.ready || o.recovery != nil && slices.Contains(o.recovery.attach, id), "Unplanned execution attachment")
		o.generation++
		o.turns[id] = &turn{runID: str(c["runId"]), generation: int64(o.generation), baseline: num(c["baseline"])}
		return object{"taskId": id, "generation": o.generation}
	}
	ticket := obj(c["ticket"])
	id := str(ticket["taskId"])
	t := o.turns[id]
	if t == nil || t.generation != num(ticket["generation"]) {
		if c["kind"] == "end" {
			return nil
		}
		return "ignore"
	}
	if c["kind"] == "end" {
		delete(o.turns, id)
		failed := t.result == true || t.result == nil && t.errored
		return object{"failed": c["compacting"] == true && t.result == nil || c["steerRestart"] != true && (t.abnormal || failed), "sawResult": t.result != nil, "lastResultError": t.result == true, "errored": t.errored, "abnormalExit": t.abnormal, "failureMessage": t.message}
	}
	if t.mismatch {
		return "ignore"
	}
	if c["expectedSession"] != nil && c["observedSession"] != nil && c["expectedSession"] != c["observedSession"] {
		t.mismatch = true
		t.errored = true
		t.abnormal = true
		return "stopForSessionMismatch"
	}
	e := obj(c["event"])
	switch e["kind"] {
	case "error":
		t.errored = true
		if e["message"] != nil {
			t.message = e["message"]
		}
	case "processExit":
		t.abnormal = e["success"] != true
	case "reattachFailed":
		t.abnormal = true
	case "result":
		t.result = e["failed"]
	case "output":
	default:
		check(errors.New("Unknown turn observation"))
	}
	if c["rawSeq"] != nil && num(c["rawSeq"]) <= t.baseline {
		return "replay"
	}
	return "publish"
}
