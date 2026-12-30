package owner

import (
	"errors"
	"strconv"
	"strings"
)

// Preserve JS UTF-16 code units across JSON decoding. Double every literal
// marker, including escaped markers. Never reinterpret a literal backslash.
const marker = "\ue000"

func parseQueueJSON(raw string) object {
	var b strings.Builder
	for i := 0; i < len(raw); {
		switch {
		case strings.HasPrefix(raw[i:], marker):
			b.WriteString(marker + marker)
			i += len(marker)
		case raw[i] == '\\' && i+1 < len(raw):
			if raw[i+1] == 'u' && i+6 <= len(raw) {
				n, err := strconv.ParseUint(raw[i+2:i+6], 16, 16)
				check(err)
				if n == 0xe000 {
					b.WriteString(marker + marker)
					i += 6
					continue
				}
				if n >= 0xd800 && n <= 0xdfff {
					b.WriteString(marker + raw[i+2:i+6])
					i += 6
					continue
				}
			}
			b.WriteString(raw[i : i+2])
			i += 2
		default:
			b.WriteByte(raw[i])
			i++
		}
	}
	return decode(b.String())
}
func queueJSON(m object) string {
	return restoreUnits(encode(m))
}
func restoreUnits(text string) string {
	var b strings.Builder
	for {
		left, tail, found := strings.Cut(text, marker)
		b.WriteString(left)
		if !found {
			return b.String()
		}
		if strings.HasPrefix(tail, marker) {
			b.WriteString(marker)
			text = tail[len(marker):]
		} else {
			b.WriteString("\\u")
			text = tail
		}
	}
}

type conflict string

func allow(ok bool, why string) {
	if !ok {
		panic(conflict(why))
	}
}
func optional(m object, key string, v any) {
	if v == nil {
		delete(m, key)
	} else {
		m[key] = v
	}
}
func unresolved(m object) bool { return m["status"] == "sending" || m["status"] == "unknown" }
func editing(m object, now int64) bool {
	return m["editingUntil"] != nil && num(m["editingUntil"]) > now
}

type queue struct {
	state object
	items []object
}

func loadQueue(raw any) queue {
	state := object{"messages": []any{}, "revision": 0, "paused": false, "runId": nil}
	if raw != nil {
		state = parseQueueJSON(str(raw))
	}
	_, hasPause := state["paused"].(bool)
	require(list(state["messages"]) != nil && hasPause && num(state["revision"]) >= 0, "Invalid persisted queue state")
	q := queue{state: state}
	for _, item := range list(state["messages"]) {
		m := obj(item)
		require(m != nil && str(m["id"]) != "" && m["fingerprint"] != nil && m["version"] != nil && m["text"] != nil && (m["mode"] == "send" || m["mode"] == "queue"), "Invalid persisted message")
		switch m["status"] {
		case "queued", "sending", "delivered", "rejected", "unknown", "cancelled":
		default:
			check(errors.New("Invalid persisted delivery status"))
		}
		q.items = append(q.items, m)
	}
	q.normalize()
	return q
}
func (q queue) normalize() int {
	pending := 0
	for _, m := range q.items {
		if m["status"] != "delivered" && m["status"] != "cancelled" {
			pending++
		}
	}
	if pending == 0 {
		q.state["paused"] = false
	}
	return pending
}
func (q queue) canSend(start bool) {
	for _, m := range q.items {
		allow(!unresolved(m), "Wait for the previous message delivery to be confirmed.")
	}
	allow(q.state["runId"] != nil || start, "The task cannot start a new run yet.")
}
func (q queue) claim(m object, start bool) object {
	q.canSend(start)
	allow(m != nil, "Message not found.")
	allow(m["status"] == "queued", "This message is no longer waiting.")
	m["status"] = "sending"
	m["mode"] = "send"
	optional(m, "runId", q.state["runId"])
	return m
}
func (q queue) edit(m, a object, now int64, start bool) object {
	allow(m != nil, "Message not found.")
	if a["version"] != nil {
		allow(num(a["version"]) == num(m["version"]), "This message changed. Reload it before editing.")
	}
	active := m["editToken"] != nil && editing(m, now)
	token := a["token"]
	switch a["action"] {
	case "delete":
		allow(m["status"] != "sending" && m["status"] != "delivered", "The message has already been sent.")
		allow(!active, "This message is being edited.")
		m["status"] = "cancelled"
	case "send":
		allow(m["status"] == "queued", "Only waiting messages can be sent.")
		allow(!active, "Finish editing before sending.")
		allow(a["expectedRunId"] == q.state["runId"], "The active run changed. Try again.")
		return q.claim(m, start)
	case "edit", "renew", "release", "save":
		allow(m["status"] == "queued", "This message is no longer waiting.")
		if a["action"] == "edit" {
			allow(!active || token == m["editToken"], "This message is being edited on another device.")
			m["editToken"] = token
		} else {
			allow(active && token == m["editToken"], "The edit session expired. Your draft is preserved; reopen the message.")
		}
		if a["action"] == "save" {
			m["text"] = a["text"]
			m["version"] = num(m["version"]) + 1
			delete(m, "images")
			for _, k := range []string{"attachments", "skills", "authoredText", "imageOnly"} {
				optional(m, k, a[k])
			}
		}
		if a["action"] == "renew" || a["action"] == "edit" {
			m["editingUntil"] = now + 60000
		} else {
			delete(m, "editToken")
			delete(m, "editingUntil")
		}
	default:
		check(errors.New("Invalid edit action"))
	}
	return nil
}
func (q queue) complete(reason any) {
	if c := obj(q.state["compaction"]); c["status"] == "running" {
		c["status"] = "completed"
		if reason != nil {
			c["status"] = "failed"
			c["error"] = reason
		}
	}
}
func (q queue) submitted(m object) bool {
	for _, old := range q.items {
		if old["id"] == m["id"] {
			allow(old["fingerprint"] == m["fingerprint"], "This message ID was already used with different content.")
			return true
		}
	}
	return false
}

func (q *queue) transition(op object) (bool, object) {
	s := q.state
	id := op["id"]
	var msg object
	for _, m := range q.items {
		if m["id"] == id {
			msg = m
			break
		}
	}
	start := op["canStart"] == true
	switch op["kind"] {
	case "submit":
		m := obj(op["message"])
		if q.submitted(m) {
			return false, nil
		}
		allow(q.normalize() < 100, "The message queue is full.")
		if m["mode"] == "send" {
			allow(op["expectedRunId"] == s["runId"], "The active run changed. Review the message and send again.")
			q.canSend(start)
			allow(s["runId"] == nil || op["hasSettings"] != true, "Model and permission changes apply to queued messages or the next run.")
		}
		m["status"] = "queued"
		q.items = append(q.items, m)
		s["messages"] = append(list(s["messages"]), m)
	case "act":
		return true, q.edit(msg, obj(op["action"]), num(op["now"]), start)
	case "claimSend":
		return true, q.claim(msg, start)
	case "claimNext":
		if s["paused"] == true || s["runId"] != nil || !start {
			return false, nil
		}
		for _, m := range q.items {
			if unresolved(m) || m["status"] == "rejected" {
				return false, nil
			}
		}
		for _, m := range q.items {
			if m["status"] == "queued" {
				if editing(m, num(op["now"])) {
					return false, nil
				}
				m["status"] = "sending"
				return true, m
			}
		}
		return false, nil
	case "beginRun":
		for _, m := range q.items {
			if m["status"] == "sending" && m["runId"] == nil {
				m["runId"] = id
			}
		}
		delete(s, "creationReserved")
		delete(s, "executionId")
		delete(s, "compaction")
		if op["retained"] == true {
			s["executionId"] = id
		}
		if op["compaction"] != nil {
			s["compaction"] = object{"requestId": op["compaction"], "status": "running"}
		}
		s["runId"] = id
		s["runtimeStarted"] = false
		s["protocol"] = "interactive"
		optional(s, "initialMessageId", op["initialMessage"])
	case "startingRuntime":
		allow(s["runId"] == op["runId"], "The active run changed.")
		allow(s["runtimeStarted"] != true, "Execution admission was already recorded.")
		s["runtimeStarted"] = true
	case "sharedRuntimeStarted":
		s["runtimeStarted"] = true
	case "pause":
		s["paused"] = true
	case "resume":
		for _, m := range q.items {
			allow(!unresolved(m), "Resolve unconfirmed delivery before resuming the queue.")
		}
		s["paused"] = false
	case "rejectBeforeStart":
		if s["runtimeStarted"] == true {
			return false, nil
		}
		for _, m := range q.items {
			if m["status"] == "sending" {
				m["status"] = "rejected"
				m["error"] = op["error"]
			}
		}
		s["runId"] = nil
		s["paused"] = true
	case "rejectStart":
		if s["runId"] != nil || msg["status"] != "sending" {
			return false, nil
		}
		msg["status"] = "rejected"
		msg["error"] = op["error"]
		s["paused"] = true
	case "delivered":
		if !unresolved(msg) {
			return false, nil
		}
		msg["status"] = "delivered"
		delete(msg, "error")
	case "sharedDeliveryFailed", "settleSteer":
		if msg == nil || msg["status"] == "delivered" {
			return false, nil
		}
		if op["delivery"] == "delivered" {
			msg["status"] = "delivered"
			break
		}
		s["paused"] = true
		switch {
		case op["unknown"] == true || op["delivery"] == "unknown":
			msg["status"] = "unknown"
			msg["error"] = "Delivery could not be confirmed. Check the conversation before sending again."
		case op["delivery"] == "receiptLost":
			msg["status"] = "unknown"
			msg["error"] = "Delivery could not be confirmed."
		case op["delivery"] == "rejected":
			msg["status"] = "rejected"
			msg["error"] = "The active run could not accept this message."
		default:
			msg["status"] = "rejected"
			msg["error"] = "The shared session rejected this message."
		}
	case "recover", "stopWaiting", "finish":
		q.end(op)
	default:
		check(errors.New("Unknown queue action"))
	}
	return true, nil
}

func (q queue) end(op object) {
	s := q.state
	live, stop, finish := op["live"] == true, op["kind"] == "stopWaiting", op["kind"] == "finish"
	for _, m := range q.items {
		if m["status"] != "sending" {
			continue
		}
		if !live && !finish && s["runtimeStarted"] != true && m["id"] == s["initialMessageId"] {
			m["status"] = "queued"
			delete(m, "runId")
		} else if !stop {
			m["status"] = "unknown"
			s["paused"] = true
			m["error"] = "Delivery could not be confirmed after reconnecting."
			if finish {
				m["error"] = "The run ended before delivery was confirmed."
			}
		}
	}
	if live {
		return
	}
	var reason any
	switch {
	case stop:
		s["paused"] = true
		reason = "Context compaction was stopped."
	case finish:
		if op["failed"] == true {
			s["paused"] = true
			reason = op["error"]
			if reason == nil {
				reason = "Context compaction did not finish. Try again."
			}
		}
	default:
		if s["runId"] != nil {
			s["paused"] = true
		}
		reason = "Context compaction could not be confirmed after restarting. You can try again."
	}
	s["runId"] = nil
	q.complete(reason)
}
func (o *Owner) queue(id string, op object) object {
	row := o.one("SELECT q.state FROM tasks t LEFT JOIN task_message_state q ON t.id=q.task_id WHERE t.id=?", id)
	require(row != nil, "Task disappeared during queue transition")
	q := loadQueue(row["state"])
	changed, claimed := q.transition(op)
	if op["preview"] == true {
		return object{"changed": false, "runId": q.state["runId"]}
	}
	if op["kind"] == "startingRuntime" {
		n, err := o.exec("UPDATE tasks SET status='running',interrupted=0,last_raw_seq=0,updated_at=? WHERE id=? AND status IN ('queued','idle','failed','running','awaiting_approval','awaiting_input')", op["now"], id).RowsAffected()
		check(err)
		allow(n == 1, "This task is closed.")
	}
	if changed {
		q.normalize()
		q.state["revision"] = num(q.state["revision"]) + 1
		o.exec("INSERT INTO task_message_state(task_id,state) VALUES(?,?) ON CONFLICT(task_id) DO UPDATE SET state=excluded.state", id, queueJSON(q.state))
	}
	result := object{"changed": changed, "runId": q.state["runId"]}
	if claimed != nil {
		result["claimed"] = queueJSON(claimed)
	}
	return result
}

// Only the first queued edit may delay FIFO delivery. Re-evaluate eligibility
// at claim time, since another client can renew or release the lease.
func (q queue) readyAt(now int64) any {
	if q.state["paused"] == true || q.state["runId"] != nil {
		return nil
	}
	for _, m := range q.items {
		if unresolved(m) || m["status"] == "rejected" {
			return nil
		}
	}
	for _, m := range q.items {
		if m["status"] == "queued" {
			if editing(m, now) {
				return m["editingUntil"]
			}
			return now
		}
	}
	return nil
}
