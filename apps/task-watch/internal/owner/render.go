package owner

import (
	"bytes"
	"cmp"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"maps"
	"strings"
)

// Stored display JSON is also the versioned content source. Use the same
// escaping for full bodies, previews, and subsequently expanded members.
func displayJSON(value any) string {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	check(enc.Encode(value))
	return restoreUnits(strings.TrimSuffix(buf.String(), "\n"))
}
func unpack(raw string) []object {
	items := list(parseQueueJSON(`{"items":` + raw + "}")["items"])
	out := make([]object, 0, len(items))
	for _, value := range items {
		out = append(out, obj(value))
	}
	return out
}
func selected(m object, keys ...string) object {
	result := object{}
	for _, k := range keys {
		if value, ok := m[k]; ok {
			result[k] = value
		}
	}
	return result
}
func logItem(seq int64, event object) object {
	kind := event["kind"]
	p := obj(event["payload"])
	item := object{"key": seq, "endSeq": seq, "kind": kind}
	if kind == "assistant_text" {
		item["text"], item["ts"], item["agent"] = str(p["text"]), event["ts"], event["agent"]
		if id, ok := p["messageId"].(string); ok {
			item["messageId"] = id
		}
		if oneOf(p["phase"], "partial", "progress", "final") {
			item["phase"] = p["phase"]
		}
		optional(item, "replyTo", p["replyTo"])
		optional(item, "pinkyReport", p["pinkyReport"])
		optional(item, "pinkyOptions", p["pinkyOptions"])
	} else {
		if oneOf(kind, "tool_call", "tool_result") {
			summary := selected(p, "id", "tool_use_id", "status", "is_error", "exit_code")
			if kind == "tool_call" {
				optional(summary, "name", p["name"])
				summary["traceTitle"] = toolSummary(p)
			}
			item["detailsDeferred"], event["payload"] = true, summary
		}
		item["event"] = event
	}
	return item
}
func hiddenContext(item object) bool {
	p := payload(item)
	if subtype(item) != "followup" || obj(item["event"])["agent"] != "codex" || p["source"] != "local" {
		return false
	}
	text := strings.TrimSpace(str(p["text"]))
	const end = "</environment_context>"
	return strings.HasPrefix(text, "<environment_context>") && strings.HasSuffix(text, end) && strings.Index(text, end) == len(text)-len(end)
}
func appendItem(log []object, item object) []object {
	if len(log) > 0 && item["kind"] == "assistant_text" {
		last := log[len(log)-1]
		if last["kind"] == "assistant_text" && last["agent"] == item["agent"] && last["messageId"] == item["messageId"] && (item["messageId"] != nil || last["phase"] == item["phase"]) {
			last["endSeq"], last["text"] = item["endSeq"], str(last["text"])+str(item["text"])
			return log
		}
	}
	return append(log, item)
}

func summary(steps []object) object {
	tools, errors := 0, 0
	result := object{"count": len(steps)}
	for _, step := range steps {
		if step["kind"] == "tool" {
			tools++
		}
		if step["state"] == "error" {
			errors++
		}
		if step["state"] == "running" && result["running"] == nil {
			result["running"] = step["title"]
		}
	}
	count, unit := len(steps), "step"
	if tools > 0 {
		count, unit = tools, "tool"
	}
	if count != 1 {
		unit += "s"
	}
	result["label"], result["failed"] = fmt.Sprintf("Activity · %d %s", count, unit), errors
	return result
}
func digest(body string) string { return fmt.Sprintf("%x", sha256.Sum256([]byte(body))) }
func wire(row object, body string, end, revision int64) string {
	const limit = 48 << 10
	item := maps.Clone(row)
	item["endSeq"], item["revision"] = end, revision
	if row["type"] == "activity" {
		item["summary"], item["details"], item["items"] = summary(row["operations"].([]object)), true, []any{}
		delete(item, "operations")
		if preview := str(item["preview"]); preview != "" && len(displayJSON(item)) > limit {
			for _, m := range members(row) {
				if m["text"] == preview {
					full := fmt.Sprintf(`{"type":"message","key":%d,"item":%s}`, key(m), displayJSON(m))
					item["preview"], item["previewContent"] = clip(preview, 2000)+"…", object{"key": key(row), "member": key(m), "version": digest(full), "label": "Load full progress message"}
				}
			}
		}
	}
	if result := displayJSON(item); len(result) <= limit {
		return result
	}
	source := obj(row["item"])
	event := obj(source["event"])
	preview := clip(cmp.Or(str(source["text"]), str(payload(source)["text"])), 2000)
	label := "Load full message"
	if source["kind"] == "output_image" {
		label = "Load image"
	} else if row["type"] == "failure" {
		label = "Load error details"
	}
	placeholder := object{"key": key(row), "endSeq": end, "kind": "assistant_text", "text": preview, "agent": cmp.Or(str(source["agent"]), str(event["agent"]), "codex")}
	optional(placeholder, "replyTo", source["replyTo"])
	optional(placeholder, "ts", cmp.Or(source["ts"], event["ts"]))
	if source["kind"] == "status" {
		placeholder = maps.Clone(source)
		p := selected(payload(source), "subtype", "replyTo", "messageId")
		p["text"] = preview
		e := maps.Clone(event)
		e["payload"] = p
		placeholder["event"] = e
	}
	return displayJSON(object{"type": "message", "key": key(row), "endSeq": end, "revision": revision, "item": placeholder,
		"content": object{"key": key(row), "version": digest(body), "label": label}})
}

const saveRow = `INSERT INTO conversation_rows(task_id,seq,block_start,end_seq,revision,body_json,wire_json)
 VALUES (?,?,?,?,?,?,?) ON CONFLICT(task_id,seq) DO UPDATE SET block_start=excluded.block_start,
 end_seq=excluded.end_seq,revision=excluded.revision,body_json=excluded.body_json,wire_json=excluded.wire_json`

func replyLinks(item object) bool {
	text := str(item["text"])
	return item["kind"] == "assistant_text" && (strings.Contains(text, "[") || strings.Contains(text, "/.palmagent/delivered-images/"))
}

func (o *Owner) saveBlock(id string, start int64, log []object, revision int64, previous bool) bool {
	links := false
	prior := map[int64]string{}
	identities := map[int64]int64{}
	for _, old := range o.rows("SELECT seq,body_json FROM conversation_rows WHERE task_id=? AND block_start=? AND body_json IS NOT NULL", id, start) {
		seq, body := num(old["seq"]), str(old["body_json"])
		prior[seq] = body
		row := decode(body)
		if row["type"] == "activity" {
			identity := seq
			if row["disclosureKey"] != nil {
				identity = num(row["disclosureKey"])
			}
			for _, member := range list(row["items"]) {
				identities[key(obj(member))] = identity
			}
		}
	}
	used := map[int64]bool{}
	for _, row := range projectConversation(log, !previous) {
		seq := key(row)
		end := seq
		if row["type"] == "failure" && previous {
			row["previous"] = true
		}
		if item := obj(row["item"]); item["endSeq"] != nil {
			end = num(item["endSeq"])
		}
		var identity, fallback int64
		for _, m := range members(row) {
			if m["endSeq"] != nil {
				end = max(end, num(m["endSeq"]))
			} else {
				end = max(end, key(m))
			}
			if old := identities[key(m)]; identity == 0 && !used[old] {
				identity = old
			}
			if fallback == 0 && !used[key(m)] {
				fallback = key(m)
			}
		}
		if row["type"] == "activity" {
			identity = cmp.Or(identity, fallback, seq)
			used[identity] = true
			row["disclosureKey"] = identity
		}
		body := displayJSON(row)
		old := prior[seq]
		delete(prior, seq)
		if old != body {
			if item := obj(row["item"]); replyLinks(item) {
				links = true
			}
			o.exec(saveRow, id, seq, start, end, revision, body, wire(row, body, end, revision))
		}
	}
	for k := range prior {
		o.exec("UPDATE conversation_rows SET revision=?,body_json=NULL,wire_json=NULL WHERE task_id=? AND seq=?", revision, id, k)
	}
	return links
}

func (o *Owner) render(id string, cursor int64, batch object, assigned []object, text bool) {
	meta := obj(batch["metadata"])
	require(meta != nil, "Missing projection metadata")
	start := int64(1)
	base := cursor - int64(len(assigned))
	log := []object{}
	if state := o.one("SELECT cursor,block_start,log_json FROM conversation_state WHERE task_id=?", id); state != nil {
		require(num(state["cursor"]) == base, "Conversation cursor mismatch")
		start = num(state["block_start"])
		log = unpack(str(state["log_json"]))
	} else {
		require(base == 0, "Missing conversation state")
	}
	task := o.one("SELECT agent,session_id FROM tasks WHERE id=?", id)
	split := int64(0)
	if meta["boundary"] != nil {
		split = num(meta["boundary"])
		require(split >= 0 && split <= int64(len(assigned)), "Invalid projection boundary")
	}
	// Extending one visible message cannot change grouping or terminal
	// evidence. Match the exact previous row before using this shortcut.
	var previous string
	size := len(log)
	if text && size > 0 && log[size-1]["kind"] == "assistant_text" {
		previous = displayJSON(message(log[size-1]))
	}
	events := list(batch["events"])
	for i, row := range assigned {
		seq := num(row["seq"])
		if split > 0 && int64(i) == split {
			o.saveBlock(id, start, log, seq-1, false)
		}
		source := obj(events[i])
		raw := cmp.Or(str(row["compact"]), str(source["payload"]))
		p := parseQueueJSON(`{"payload":` + raw + "}")["payload"]
		event := object{"taskId": id, "agent": task["agent"], "kind": source["kind"], "payload": p, "ts": source["ts"]}
		optional(event, "sessionId", task["session_id"])
		item := logItem(seq, event)
		if hiddenContext(item) {
			continue
		}
		if boundary(item) && len(log) > 0 {
			o.saveBlock(id, start, log, seq, true)
			start = seq
			log = nil
		}
		log = appendItem(log, item)
	}
	extended := false
	if previous != "" && len(log) == size {
		last := log[size-1]
		row := message(last)
		body := displayJSON(row)
		n, err := o.exec(`UPDATE conversation_rows SET end_seq=?,revision=?,body_json=?,wire_json=?
			WHERE task_id=? AND seq=? AND end_seq=? AND body_json=?`, cursor, cursor, body, wire(row, body, cursor, cursor), id, key(last), base, previous).RowsAffected()
		check(err)
		extended = n == 1
		if extended {
			batch["links"] = replyLinks(last)
		}
	}
	if !extended && o.saveBlock(id, start, log, cursor, false) {
		batch["links"] = true
	}
	o.exec(`INSERT INTO conversation_state(task_id,cursor,block_start,log_json,activity) VALUES(?,?,?,?,?)
 ON CONFLICT(task_id) DO UPDATE SET cursor=excluded.cursor,block_start=excluded.block_start,log_json=excluded.log_json,activity=excluded.activity`,
		id, cursor, start, displayJSON(log), activity(log))
	o.exec("DELETE FROM conversation_dirty WHERE task_id=?", id)
}
