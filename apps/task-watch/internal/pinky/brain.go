package pinky

import (
	"strings"
	"unicode/utf16"
)

func units(s string) int   { return len(utf16.Encode([]rune(s))) }
func validText(v any) bool { s := text(v); return strings.TrimSpace(s) != "" && units(s) <= 32000 }

// Validate against the admitted trigger and the host's tool list, never a
// provider-supplied event, room, delivery key, permission or account.
func decision(trigger string, v obj, tools []any, step, now int64) obj {
	kind := text(v["type"])
	reply := obj{"type": "reply", "message": v["message"]}
	switch kind {
	case "reply":
		if validText(v["message"]) {
			return reply
		}
	case "clarify":
		options, ok := v["options"].([]any)
		if trigger != "message" || !ok || !validText(v["message"]) {
			break
		}
		labels := []string{}
		seen := map[string]bool{}
		for _, raw := range options {
			if !validText(raw) {
				continue
			}
			label := strings.TrimSpace(text(raw))
			if seen[label] || units(label) > 160 || strings.ContainsAny(label, "\r\n") {
				return reply
			}
			labels = append(labels, label)
			seen[label] = true
		}
		if len(labels) < 2 || len(labels) > 5 {
			return reply
		}
		return obj{"type": kind, "message": v["message"], "options": labels}
	case "tool_call":
		if step >= 8 || data(v["args"]) == nil {
			break
		}
		for _, name := range tools {
			if text(name) != "" && name == v["name"] {
				return obj{"type": kind, "name": name, "args": v["args"]}
			}
		}
	case "delegate":
		if trigger == "message" && validText(v["assignment"]) && validText(v["acknowledgment"]) {
			return obj{"type": kind, "assignment": v["assignment"], "acknowledgment": v["acknowledgment"]}
		}
	case "wait":
		until := integer(v["until"])
		if trigger == "wakeup" && until > now && until <= 8640000000000000 && validText(v["reason"]) {
			return obj{"type": kind, "until": until, "reason": v["reason"]}
		}
	case "silent":
		if trigger == "wakeup" {
			return obj{"type": kind}
		}
	}
	require(false, "Invalid or unauthorized Pinky decision")
	return nil
}

func (d stmt) brain(op string, c obj) any {
	room, id, step := c["room"], c["id"], integer(c["step"])
	switch op {
	case "admit":
		encoded := jsonText(c["event"])
		d.exec("INSERT INTO turns(room,id,event) VALUES(?,?,?) ON CONFLICT DO NOTHING", room, id, encoded)
		saved := d.one("SELECT event FROM turns WHERE room=? AND id=?", room, id)
		require(jsonText(parse(saved["event"])) == encoded, "Pinky event identity already used for another input")
	case "currentTool":
		return d.one(`SELECT json_extract(c.decision,'$.name') AS name FROM calls c JOIN turns t ON t.room=c.room AND t.id=c.id
 WHERE c.room=? AND c.id=? AND t.outcome IS NULL ORDER BY c.step DESC LIMIT 1`, room, id)["name"]
	case "read":
		entry := d.one("SELECT outcome,delivered,enqueued FROM turns WHERE room=? AND id=?", room, id)
		require(entry != nil, "Unknown Pinky turn")
		observations := []obj{}
		if entry["outcome"] != nil {
			return obj{"decision": parse(entry["outcome"]), "observations": observations, "enqueued": entry["enqueued"] == int64(1), "delivered": entry["delivered"] == int64(1)}
		}
		result := obj{"delivered": false}
		for _, r := range d.rows("SELECT decision,result FROM calls WHERE room=? AND id=? ORDER BY step", room, id) {
			call := parse(r["decision"])
			if r["result"] == nil {
				result["decision"] = call
				break
			}
			observations = append(observations, obj{"call": call, "result": r["result"]})
		}
		result["observations"] = observations
		return result
	case "decide":
		row := d.one(`SELECT outcome,event,(SELECT count(*) FROM calls WHERE room=? AND id=? AND result IS NOT NULL) AS completed,
 (SELECT count(*) FROM calls WHERE room=? AND id=?) AS started FROM turns WHERE room=? AND id=?`, room, id, room, id, room, id)
		require(row != nil && row["outcome"] == nil && row["started"] == step && row["completed"] == step, "Stale Pinky decision")
		answer := decision(text(parse(row["event"])["type"]), data(c["decision"]), items(c["tools"]), step, integer(c["now"]))
		if answer["type"] == "tool_call" {
			d.exec("INSERT INTO calls(room,id,step,decision) VALUES(?,?,?,?)", room, id, step, jsonText(answer))
		} else {
			d.exec("UPDATE turns SET outcome=? WHERE room=? AND id=?", jsonText(answer), room, id)
		}
		return answer
	case "observe":
		result := d.one("UPDATE calls SET result=coalesce(result,?) WHERE room=? AND id=? AND step=? RETURNING result", c["result"], room, id, step)
		require(result != nil, "Unknown Pinky tool call")
		return result["result"]
	case "pending":
		rows := d.rows("SELECT room AS roomId,id AS eventId,event FROM turns WHERE delivered=0 ORDER BY rowid")
		for _, r := range rows {
			r["event"] = parse(r["event"])
		}
		return rows
	case "enqueued":
		require(d.exec("UPDATE turns SET enqueued=1 WHERE room=? AND id=? AND json_extract(outcome,'$.type')='delegate'", room, id), "Pinky delegation has not committed")
	case "ack":
		require(d.exec(`UPDATE turns SET delivered=1 WHERE room=? AND id=? AND outcome IS NOT NULL
 AND (json_extract(outcome,'$.type')!='delegate' OR enqueued=1)`, room, id), "Pinky decision has not committed")
	default:
		require(false, "Unknown Pinky journal command")
	}
	return nil
}
