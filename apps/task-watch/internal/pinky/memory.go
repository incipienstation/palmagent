package pinky

import (
	"golang.org/x/text/cases"
	"golang.org/x/text/language"
	"golang.org/x/text/unicode/norm"
	"strings"
)

func normalized(value any) string {
	s := cases.Lower(language.Und).String(norm.NFKC.String(text(value)))
	return strings.Join(strings.Fields(s), " ")
}
func (d stmt) settings() obj {
	return d.one("SELECT barrier,next,digest,revision FROM settings WHERE id=1")
}
func (d stmt) assistant() obj { return d.one("SELECT * FROM assistant WHERE id=1") }
func (d stmt) notes() []obj   { return d.rows("SELECT * FROM notes ORDER BY id DESC") }

func (d stmt) memory(op string, c obj) any {
	now := integer(c["now"])
	switch op {
	case "settings":
		return d.settings()
	case "assistant":
		return d.assistant()
	case "read":
		return obj{"enabled": d.assistant()["enabled"] == int64(1), "notes": d.notes()}
	case "forget":
		if d.exec("DELETE FROM notes WHERE id=?", c["id"]) {
			d.exec("UPDATE settings SET barrier=max(barrier,?),revision=revision+1 WHERE id=1", now)
		}
	case "apply":
		return d.apply(data(c["change"]))
	case "configure":
		current, change := d.assistant(), data(c["change"])
		if change["type"] == "brain" && current["enabled"] != int64(1) {
			return nil
		}
		if change["type"] == "enable" && change["migrate"] == true && current != nil {
			return nil
		}
		enabled, brain, barrier := int64(1), text(change["brain"]), int64(0)
		if change["type"] == "disable" {
			enabled, brain, barrier = 0, "chat", now
		}
		require(brain == "codex" || brain == "claude" || brain == "chat", "Invalid Pinky provider")
		if current["enabled"] == enabled && current["brain"] == brain {
			return nil
		}
		d.exec("INSERT OR REPLACE INTO assistant(id,enabled,brain) VALUES(1,?,?)", enabled, brain)
		d.exec("UPDATE settings SET research=NULL,revision=revision+1,barrier=max(barrier,?) WHERE id=1", barrier)
	case "claim":
		return d.exec(`UPDATE settings SET next=? WHERE id=1 AND revision=? AND next<=?
 AND EXISTS(SELECT 1 FROM assistant WHERE enabled=1)`, now+3600000, c["revision"], now)
	case "reviewed":
		d.exec("UPDATE settings SET digest=? WHERE id=1", c["digest"])
		if wait := data(c["wait"]); wait != nil {
			d.exec("UPDATE assistant SET wake_at=?,reason=? WHERE id=1", wait["until"], wait["reason"])
		} else {
			d.exec("UPDATE assistant SET wake_at=NULL,reason=NULL WHERE id=1 AND wake_at<=?", now)
		}
	default:
		require(false, "Unknown Pinky memory command")
	}
	return nil
}

// Semantic matches come from the Brain. Exact matches and all authority,
// ordering, capacity and deletion checks are committed with the receipt.
func (d stmt) apply(c obj) string {
	receipt, at, source, note := c["receipt"], integer(c["at"]), c["source"], data(c["note"])
	if previous := d.one("SELECT result FROM receipts WHERE id=?", receipt); previous != nil {
		return text(previous["result"])
	}
	if d.assistant()["enabled"] != int64(1) || at <= integer(d.settings()["barrier"]) {
		return "Memory disabled or changed since this request."
	}
	notes := d.notes()
	old := map[int64]obj{}
	ids := []int64{}
	seen := map[int64]bool{}
	add := func(id int64) {
		if !seen[id] {
			seen[id] = true
			ids = append(ids, id)
		}
	}
	for _, raw := range items(c["replace"]) {
		add(integer(raw))
	}
	for _, row := range notes {
		id := integer(row["id"])
		old[id] = row
		if note != nil && row["space"] == note["space"] && row["kind"] == note["kind"] &&
			(normalized(row["topic"]) == normalized(note["topic"]) || normalized(row["text"]) == normalized(note["text"])) {
			add(id)
		}
	}
	for _, id := range ids {
		row := old[id]
		if row == nil || integer(row["updatedAt"]) > at {
			return "A memory has changed. Check the latest notes."
		}
		if note != nil && row["space"] != note["space"] {
			return "Keep each Space separate."
		}
		if source == "worker" && row["source"] != "worker" {
			return "Keep the user’s note."
		}
	}
	if note != nil && len(notes)-len(ids) >= 48 {
		return "Memory is full. Ask which notes to forget."
	}
	for _, id := range ids {
		d.exec("DELETE FROM notes WHERE id=?", id)
	}
	result, barrier := "Forgotten.", at
	if note != nil {
		d.exec("INSERT INTO notes(kind,space,topic,text,source,updatedAt) VALUES(?,?,?,?,?,?)", note["kind"], note["space"], note["topic"], note["text"], source, at)
		result, barrier = "Saved.", 0
	}
	d.exec("UPDATE settings SET revision=revision+1,barrier=max(barrier,?) WHERE id=1", barrier)
	d.exec("INSERT INTO receipts VALUES(?,?)", receipt, result)
	return result
}
