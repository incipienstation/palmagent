package owner

import (
	"cmp"
	"strings"
	"unicode/utf8"
)

// Keep UTF-16 preview limits without splitting an encoded surrogate marker.
func clip(s string, limit int) string {
	for i := 0; i < len(s); {
		r, size := utf8.DecodeRuneInString(s[i:])
		width := 1
		if r > 0xffff {
			width = 2
		}
		if strings.HasPrefix(s[i:], marker) {
			if strings.HasPrefix(s[i+size:], marker) {
				size += len(marker)
			} else {
				size += 4
			}
		}
		if width > limit {
			return s[:i]
		}
		limit -= width
		i += size
	}
	return s
}
func short(s string) string { return clip(strings.Join(strings.Fields(s), " "), 160) }
func toolSummary(p object) string {
	if title, ok := p["traceTitle"].(string); ok {
		return short(title)
	}
	input := obj(p["input"])
	cmd := p["command"]
	if cmd == nil {
		cmd = input["command"]
	}
	switch c := cmd.(type) {
	case string:
		return short(c)
	case []any:
		parts := []string{}
		for _, x := range c {
			if s, ok := x.(string); ok {
				parts = append(parts, s)
			}
		}
		return short(strings.Join(parts, " "))
	}
	name := str(p["name"])
	if path := cmp.Or(str(input["file_path"]), str(input["path"])); path != "" {
		return short(cmp.Or(name, "File") + " " + path)
	}
	return short(cmp.Or(name, "Tool"))
}

func attachOperations(rows, log []object, live bool) {
	owners := map[int64]object{}
	for _, row := range rows {
		if row["type"] == "activity" {
			for _, item := range members(row) {
				owners[key(item)] = row
			}
		}
	}
	type identity struct{ agent, session, id string }
	calls := map[identity]object{}
	var ops, active []object
	finish := func(interrupted bool) {
		for _, op := range active {
			if op["state"] == "running" {
				op["state"] = "unknown"
				if interrupted {
					op["state"] = "interrupted"
				}
			}
		}
		active = nil
		clear(calls)
	}
	for _, item := range log {
		kind, p, e := item["kind"], payload(item), obj(item["event"])
		if boundary(item) {
			finish(false)
		}
		if terminal(item) {
			finish(failed(item) || kind != "result")
			continue
		}
		id := str(p["tool_use_id"])
		if !traceImage(item) {
			id = cmp.Or(id, str(p["id"]))
		}
		k := identity{str(e["agent"]), str(e["sessionId"]), id}
		op := calls[k]
		if oneOf(kind, "tool_call", "tool_result") || traceImage(item) && op != nil {
			if op == nil {
				op = object{"key": key(item), "kind": "event", "title": "Tool result", "state": "running", "members": []int64{}}
				ops = append(ops, op)
				active = append(active, op)
				if id != "" {
					calls[k] = op
				}
			}
			op["members"] = append(op["members"].([]int64), key(item))
			if traceImage(item) {
				continue
			}
			if kind == "tool_call" {
				op["kind"], op["title"] = "tool", toolSummary(p)
			}
			switch status := p["status"]; {
			case failed(item):
				op["state"] = "error"
			case oneOf(status, "interrupted", "cancelled", "canceled"):
				op["state"] = "interrupted"
			case oneOf(status, "completed", "success", "succeeded") || kind == "tool_result" && !oneOf(status, "in_progress", "running", "pending"):
				op["state"] = "completed"
			case !oneOf(op["state"], "error", "completed"):
				op["state"] = "running"
			}
			continue
		}
		title, category, state := "", "event", "completed"
		switch {
		case traceImage(item):
			title = "Image output"
		case kind == "assistant_text":
			category, title = "progress", cmp.Or(short(str(item["text"])), "Progress update")
		case subtype(item) == "reasoning":
			category, title = "reasoning", "Reasoning"
		case kind == "status" && !oneOf(subtype(item), "init", "session_started", "turn_started", "dispatch", "followup", "steer", "answer", "assistant_message", "message_delivered", "usage", "context_usage", "context_compacted"):
			title = cmp.Or(short(strings.ReplaceAll(subtype(item), "_", " ")), "Status update")
			if failed(item) {
				state = "error"
			}
		default:
			continue
		}
		ops = append(ops, object{"key": key(item), "kind": category, "title": title, "state": state, "members": []int64{key(item)}})
	}
	if !live {
		finish(false)
	}
	for _, op := range ops {
		for _, member := range op["members"].([]int64) {
			if row := owners[member]; row != nil {
				row["operations"] = append(row["operations"].([]object), op)
				break
			}
		}
	}
}
