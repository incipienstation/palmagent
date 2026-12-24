package owner

import (
	"cmp"
	"maps"
	"slices"
	"strings"
)

func key(m object) int64                      { return num(m["key"]) }
func payload(m object) object                 { return obj(obj(m["event"])["payload"]) }
func oneOf(value any, choices ...string) bool { return slices.Contains(choices, str(value)) }
func subtype(item object) string {
	if item["kind"] == "status" {
		return str(payload(item)["subtype"])
	}
	return ""
}
func boundary(item object) bool { return oneOf(subtype(item), "dispatch", "followup", "turn_started") }
func terminal(item object) bool {
	return oneOf(item["kind"], "result", "error") || oneOf(subtype(item), "process_exit", "stop", "error")
}
func traceImage(item object) bool {
	return item["kind"] == "output_image" && payload(item)["source"] != "message"
}
func failed(item object) bool {
	p := payload(item)
	exit, _ := p["exit_code"].(float64)
	code, _ := p["code"].(float64)
	return item["kind"] == "error" || p["is_error"] == true || p["status"] == "failed" || exit != 0 ||
		subtype(item) == "process_exit" && code != 0 || item["kind"] == "result" && strings.HasPrefix(str(p["subtype"]), "error")
}
func activity(log []object) string {
	state := "working"
	for _, item := range log {
		switch {
		case boundary(item):
			state = "working"
		case terminal(item):
			state = "ended"
		case state == "ended":
		case oneOf(item["kind"], "question", "approval_request"):
			state = "blocked"
		case oneOf(subtype(item), "approval", "answer", "input_resolved"):
			if state == "blocked" {
				state = "working"
			}
		case state == "blocked":
		case strings.TrimSpace(str(item["text"])) != "" || item["kind"] == "output_image" && !traceImage(item):
			state = "output"
		case oneOf(item["kind"], "tool_call", "tool_result") || traceImage(item) || oneOf(subtype(item), "reasoning", "steer"):
			state = "working"
		}
	}
	return state
}
func message(item object) object  { return object{"type": "message", "key": key(item), "item": item} }
func members(row object) []object { items, _ := row["items"].([]object); return items }
func addMember(row, item object)  { row["items"] = append(members(row), item) }

type transcript struct {
	rows    []object
	failure object
	stopped bool
}

// A late phase classification belongs to the first message with that ID.
// Consecutive work bands retain their earliest member and disclosure identity.
func (t *transcript) flush(turn []object, live bool) {
	if len(turn) == 0 {
		return
	}
	phases := map[string]string{}
	var images []object
	for _, item := range turn {
		p := payload(item)
		if path, ok := p["path"]; ok && item["kind"] == "output_image" {
			images = append(images, object{"path": path, "key": key(item)})
		}
		if id := str(item["messageId"]); id != "" {
			if _, ok := phases[id]; !ok {
				phases[id] = str(item["phase"])
			}
		}
		if id := str(p["messageId"]); id != "" && p["subtype"] == "assistant_message" && phases[id] == "" && oneOf(p["phase"], "progress", "partial", "final") {
			phases[id] = str(p["phase"])
		}
	}
	withImages := func(item object) object {
		if len(images) > 0 && item["kind"] == "assistant_text" {
			item = maps.Clone(item)
			item["generatedImages"] = images
		}
		return item
	}
	progress := func(item object) bool {
		if id := str(item["messageId"]); id != "" {
			return phases[id] == "progress"
		}
		return item["phase"] == "progress"
	}
	var latest int64
	texts := map[string]bool{}
	for _, item := range turn {
		if progress(item) {
			latest = key(item)
		} else if item["kind"] == "assistant_text" {
			texts[strings.TrimSpace(str(item["text"]))] = true
		}
	}
	start := len(t.rows)
	var group, last object
	for _, item := range turn {
		p, kind := payload(item), item["kind"]
		if subtype(item) == "stop" || kind == "result" && p["subtype"] == "interrupted" {
			t.stopped = true
		}
		if t.stopped && (kind == "error" && p["code"] == "turn_result_missing" || subtype(item) == "process_exit" || kind == "result" && oneOf(p["subtype"], "interrupted", "error_during_execution")) {
			continue
		}
		if failed(item) && !oneOf(kind, "tool_call", "tool_result") {
			if t.failure == nil {
				t.failure = object{"type": "failure", "key": key(item), "previous": false}
				t.rows = append(t.rows, t.failure)
			}
			addMember(t.failure, item)
			t.failure["completed"] = false
			continue
		}
		if kind == "result" && t.failure != nil {
			t.failure["completed"] = true
		}
		if subtype(item) == "assistant_message" {
			if last != nil {
				addMember(last, item)
			}
			continue
		}
		if oneOf(kind, "status", "tool_call", "tool_result", "result") || traceImage(item) || progress(item) {
			if group == nil {
				group = object{"type": "activity", "key": key(item), "live": false, "operations": []object{}}
				last = group
				t.rows = append(t.rows, group)
			}
			addMember(group, item)
			if key(item) == latest && live {
				group["preview"] = item["text"]
			}
		} else {
			group = nil
			t.rows = append(t.rows, message(withImages(item)))
		}
		if text := strings.TrimSpace(str(p["result"])); kind == "result" && text != "" && !texts[text] {
			event := obj(item["event"])
			answer := object{"key": key(item), "kind": "assistant_text", "ts": event["ts"], "agent": event["agent"], "text": p["result"], "phase": "final"}
			if reply := obj(p["replyTo"]); reply != nil {
				n, _ := reply["key"].(float64)
				s, ok := reply["text"].(string)
				if n >= 1 && n <= float64(maxCursor) && n == float64(int64(n)) && oneOf(reply["role"], "user", "assistant") && ok {
					answer["replyTo"] = object{"key": n, "role": reply["role"], "text": clip(s, 2000)}
				}
			}
			t.rows = append(t.rows, message(withImages(answer)))
			texts[text] = true
		}
	}
	// Fold lifecycle-only bands into the next work disclosure or the final one.
	visible := t.rows[:start]
	var pending []object
	var work object
	for _, row := range t.rows[start:] {
		if row["type"] == "activity" {
			items := members(row)
			if !slices.ContainsFunc(items, func(i object) bool {
				return oneOf(i["kind"], "tool_call", "tool_result") || traceImage(i) || progress(i)
			}) {
				pending = append(pending, items...)
				continue
			}
			if len(pending) > 0 {
				items = append(pending, items...)
				pending = nil
				slices.SortFunc(items, func(a, b object) int { return cmp.Compare(key(a), key(b)) })
				row["items"], row["key"] = items, key(items[0])
			}
			work = row
		}
		visible = append(visible, row)
	}
	if work != nil {
		work["live"] = live
		work["items"] = append(members(work), pending...)
	}
	t.rows = visible
}

func projectConversation(log []object, live bool) []object {
	requests := map[string]int64{}
	decisions := map[int64]any{}
	display := make([]object, 0, len(log))
	for _, item := range log {
		p := payload(item)
		if id, ok := p["requestId"].(string); ok && item["kind"] == "approval_request" {
			requests[id] = key(item)
		}
		if subtype(item) == "approval" && oneOf(p["decision"], "approve", "deny") {
			req := obj(p["request"])
			id, hasID := req["requestId"].(string)
			_, hasTool := req["tool"].(string)
			if hasID && hasTool {
				k := requests[id]
				delete(requests, id)
				if k != 0 {
					decisions[k] = p["decision"]
					continue
				}
				decisions[key(item)] = p["decision"]
				item = maps.Clone(item)
				e := maps.Clone(obj(item["event"]))
				e["kind"], e["payload"] = "approval_request", req
				item["kind"], item["event"] = "approval_request", e
			}
		}
		display = append(display, item)
	}
	var t transcript
	var turn []object
	flush := func() { t.flush(turn, false); turn = nil }
	for _, item := range display {
		if subtype(item) == "context_compacted" {
			flush()
			continue
		}
		if boundary(item) {
			flush()
			if t.failure != nil {
				t.failure["previous"] = true
			}
			t.failure = nil
			t.stopped = false
		}
		if oneOf(subtype(item), "dispatch", "followup", "steer", "answer") || oneOf(item["kind"], "question", "approval_request") {
			flush()
			row := message(item)
			optional(row, "approvalDecision", decisions[key(item)])
			t.rows = append(t.rows, row)
		} else {
			turn = append(turn, item)
			if item["kind"] == "result" {
				flush()
			}
		}
	}
	t.flush(turn, live)
	attachOperations(t.rows, display, live)
	return slices.DeleteFunc(t.rows, func(r object) bool { return r["type"] == "activity" && len(r["operations"].([]object)) == 0 })
}
