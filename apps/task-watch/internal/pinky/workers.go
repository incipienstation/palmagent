package pinky

import (
	"time"
)

// Only the first pending command of each worker is actionable. Do not
// compose a result until all provider receipts have been reconciled.
func (s *Store) drain(d stmt, c obj) obj {
	now := integer(c["now"])
	pending := d.rows("SELECT * FROM jobs WHERE state<>'done' AND (state<>'report' OR NOT EXISTS (SELECT 1 FROM worker_outbox WHERE job=jobs.id AND body IS NOT NULL)) ORDER BY rowid")
	for _, j := range pending {
		j["input"] = parse(j["input"])
	}
	heads := d.rows("SELECT d.*,j.room,j.execution FROM worker_outbox d JOIN jobs j ON j.id=d.job WHERE d.seq IN (SELECT min(seq) FROM worker_outbox WHERE body IS NOT NULL GROUP BY job) ORDER BY d.seq")
	due := []obj{}
	var next int64
	schedule := func(at int64) {
		if at > now && (next == 0 || at < next) {
			next = at
		}
	}
	for _, row := range heads {
		if at := integer(row["due"]); at > now {
			schedule(at)
			continue
		}
		row["body"] = parse(row["body"])
		due = append(due, row)
	}
	expired := []obj{}
	if c["cleanup"] == true {
		expired = d.jobs("expired", c).([]obj)
		if len(expired) > 0 {
			schedule(now + 60000)
		}
		schedule(integer(d.one("SELECT min(expires) at FROM job_results WHERE expires>?", now)["at"]))
	}
	if s.deadline != nil {
		s.deadline.Stop()
		s.deadline = nil
	}
	if next != 0 && s.hints != nil {
		out := s.hints
		s.deadline = time.AfterFunc(time.Until(time.UnixMilli(next)), func() { out.Write([]byte{1}) })
	}
	return obj{"pending": pending, "deliveries": due, "expired": expired}
}

// Read the retained identity and compare the attempt inside the same
// transaction as the decision. A missing accepted receipt is uncertain.
// A definitive rejection is the only result eligible for a fresh attempt.
func (d stmt) reconcile(c obj) string {
	command := text(c["command"])
	row := d.one("SELECT d.*,j.room FROM worker_outbox d JOIN jobs j ON j.id=d.job WHERE d.command=? AND d.body IS NOT NULL AND d.seq=(SELECT min(seq) FROM worker_outbox WHERE job=d.job AND body IS NOT NULL)", command)
	if row == nil {
		return "conflict"
	}
	state := text(row["state"])
	resumed := state == "accepted" || state == "sending"
	attempt := integer(row["attempts"])
	if !resumed {
		attempt++
	}
	now := integer(c["now"])
	if attempt != integer(c["attempt"]) || integer(row["due"]) > now {
		return "conflict"
	}
	set := func(to, reason string, due int64) bool {
		update := obj{"state": to, "command": command, "due": due}
		if reason != "" {
			update["reason"] = reason
		}
		return d.jobs("deliveryState", update) == true
	}
	uncertain := func() string { set("unconfirmed", "uncertain", 0); return "conflict" }
	inactive := func() string { set("failed", "inactive", 0); return "conflict" }
	if c["roomActive"] != true {
		if resumed {
			return uncertain()
		}
		return inactive()
	}
	receipt := text(c["receipt"])
	switch receipt {
	case "delivered":
		return "confirm"
	case "unknown":
		return uncertain()
	case "accepted":
		if c["active"] != true && c["settled"] != true {
			return uncertain()
		}
		if state != "accepted" || integer(row["due"]) != 0 {
			set("accepted", "", 0)
		}
		return "wait"
	case "rejected":
		if !resumed || attempt >= 3 || c["active"] != true {
			set("failed", "rejected", 0)
			return "conflict"
		}
		set("retry", "rejected", now+(500<<(attempt-1)))
		return "wait"
	case "":
		if c["settled"] == true || resumed && (state == "accepted" || c["durable"] != true) {
			return uncertain()
		}
	default:
		return uncertain()
	}
	if c["active"] != true {
		return inactive()
	}
	action := data(parse(row["body"])["action"])
	if d.target(text(row["room"]), text(action["id"]), obj{"action": action["type"], "answers": action["answers"]}) == nil {
		return inactive()
	}
	if !resumed && !set("sending", "", 0) {
		return "conflict"
	}
	return "send"
}
