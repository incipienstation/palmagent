package pinky

import (
	"github.com/google/uuid"
	"strings"
)

func (d stmt) prompts(id string) []obj {
	rows := d.rows("SELECT request,prompt,posted FROM decisions WHERE job=? AND prompt IS NOT NULL ORDER BY rowid", id)
	for _, row := range rows {
		row["prompt"] = parse(row["prompt"])
	}
	return rows
}
func (d stmt) review(room string) bool {
	return d.one("SELECT 1 FROM review_policy WHERE room=?", room) != nil
}
func (d stmt) jobs(op string, c obj) any {
	id, room := text(c["id"]), text(c["room"])
	switch op {
	case "target":
		return d.target(room, id, c)
	case "enqueue":
		review := d.review(room)
		state := "queued"
		if review {
			state = "review"
		}
		input := data(c["input"])
		added := d.exec("INSERT INTO jobs(id,room,execution,state,input) VALUES(?,?,?,?,?) ON CONFLICT(id) DO NOTHING", id, room, uuid.NewString(), state, jsonText(input))
		if added && review {
			prompt := obj{"id": id + ":review", "kind": "review", "assignment": input["assignment"], "agent": input["agent"]}
			if v := input["permission"]; v != nil {
				prompt["permission"] = v
			}
			d.exec("INSERT INTO decisions(id,job,request,prompt) VALUES(?,?,?,?)", prompt["id"], id, "", jsonText(prompt))
		}
	case "hasWork":
		return d.one("SELECT 1 FROM jobs WHERE room=? AND state<>'done' LIMIT 1", room) != nil
	case "review":
		return d.review(room)
	case "setReview":
		if c["review"] == true {
			d.exec("INSERT OR IGNORE INTO review_policy VALUES (?)", room)
		} else {
			d.exec("DELETE FROM review_policy WHERE room=?", room)
		}
	case "ask":
		// Keep resolved keys through completion so reattachment cannot re-open a decision.
		if strings.HasPrefix(text(c["request"]), "async:") && !d.exec("INSERT OR IGNORE INTO worker_inbox VALUES (?,?)", id, c["request"]) {
			return nil
		}
		prompt := data(c["prompt"])
		d.exec("INSERT OR IGNORE INTO decisions(id,job,request,prompt) VALUES(?,?,?,?)", prompt["id"], id, c["request"], jsonText(prompt))
	case "resolve":
		d.exec("UPDATE decisions SET prompt=NULL WHERE job=? AND request=?", id, c["request"])
	case "posted":
		d.exec("UPDATE decisions SET posted=? WHERE id=?", c["key"], id)
	case "prompts":
		return d.prompts(id)
	case "queueDelivery":
		body := data(c["body"])
		action := data(body["action"])
		return d.exec(`INSERT INTO worker_outbox(job,key,command,kind,body,state)
      SELECT id,?,?,?,?,'queued' FROM jobs WHERE id=? AND state='running'
      ON CONFLICT(job,key) DO UPDATE SET seq=excluded.seq,command=excluded.command,body=excluded.body,state='queued',
        attempts=0,due=0,reason=NULL WHERE worker_outbox.state='failed' AND excluded.kind!='guide'`,
			c["key"], c["command"], action["type"], jsonText(body), id)
	case "deliveries":
		rows := d.rows(`SELECT d.*,j.room,j.execution FROM worker_outbox d JOIN jobs j ON j.id=d.job
      WHERE d.body IS NOT NULL ORDER BY d.seq`)
		for _, row := range rows {
			row["body"] = parse(row["body"])
		}
		return rows
	case "deliveryState":
		state := text(c["state"])
		return d.exec(`UPDATE worker_outbox SET state=?,reason=?,due=?,attempts=attempts+(?='sending'),
      body=CASE WHEN ? IN ('confirmed','unconfirmed','failed') THEN NULL ELSE body END
      WHERE command=? AND body IS NOT NULL AND (?!='sending' OR state IN ('queued','retry'))`, state, c["reason"], c["due"], state, state, c["command"], state)
	case "decideStart":
		state := "queued"
		var outcome, summary any
		if c["allow"] != true {
			state, outcome, summary = "report", "failed", "The user declined. Work did not start."
		}
		changed := d.exec("UPDATE jobs SET state=?,outcome=?,summary=? WHERE id=? AND state='review'", state, outcome, summary, id)
		if changed {
			d.exec("UPDATE decisions SET prompt=NULL WHERE job=? AND request=''", id)
		}
		return changed
	case "earlier":
		return d.one(`SELECT jobs.room FROM jobs JOIN decisions ON decisions.job=jobs.id
 WHERE jobs.state IN ('review','running') AND jobs.room<>? AND decisions.prompt IS NOT NULL
 ORDER BY decisions.rowid LIMIT 1`, room)["room"]
	case "activity":
		jobs := d.rows(`SELECT id,substr(json_extract(input,'$.request'),1,1000) AS request,state,outcome,
 substr(summary,1,1000) AS summary FROM jobs WHERE room=? AND (state!='done' OR rowid IN
 (SELECT rowid FROM jobs WHERE room=? AND state='done' ORDER BY rowid DESC LIMIT 20))
 ORDER BY state='done',rowid DESC`, room, room)
		for _, j := range jobs {
			prompts := []any{}
			if j["state"] != "done" && j["state"] != "report" {
				for _, p := range d.prompts(text(j["id"])) {
					prompts = append(prompts, p["prompt"])
				}
			}
			j["prompts"] = prompts
			j["deliveries"] = d.rows("SELECT kind,state,attempts,reason FROM worker_outbox WHERE job=? ORDER BY seq DESC LIMIT 5", j["id"])
		}
		return obj{"review": d.review(room), "jobs": jobs}
	case "pending":
		jobs := d.rows("SELECT * FROM jobs WHERE state<>'done' ORDER BY rowid")
		for _, j := range jobs {
			j["input"] = parse(j["input"])
		}
		return jobs
	case "claim":
		// Reattachment uses the execution identity without replaying file bytes.
		return d.exec("UPDATE jobs SET state='running',input=json_remove(input,'$.images','$.skills') WHERE id=? AND state='queued'", id)
	case "progress":
		d.exec("UPDATE jobs SET summary=? WHERE id=? AND state='running'", c["summary"], id)
	case "finish":
		d.exec(`UPDATE jobs SET state='report',outcome=?,summary=?,input=json_set(input,'$.report',?)
 WHERE id=? AND state='running'`, c["outcome"], c["summary"], c["report"], id)
	case "delivered":
		if d.exec(`UPDATE jobs SET state='done',input=json_object('request',json_extract(input,'$.request')),
 summary=substr(coalesce(?,summary),1,1000) WHERE id=? AND state='report'`, c["summary"], id) {
			d.exec("DELETE FROM decisions WHERE job=?", id)
		}
	default:
		require(false, "Unknown Pinky job command")
	}
	return nil
}
