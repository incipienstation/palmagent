package pinky

// Resolve a single room and retained decision in one snapshot. Never hydrate
// another worker's input or trust the caller to name the provider request.
func (d stmt) target(room, id string, c obj) obj {
	switch c["action"] {
	case "stop", "guide":
		return d.one(`SELECT id,json_extract(input,'$.brain.requestKey') AS requestKey FROM jobs
 WHERE room=? AND id=? AND state='running' AND (?='stop' OR NOT EXISTS
 (SELECT 1 FROM decisions WHERE job=jobs.id AND prompt IS NOT NULL))`, room, id, c["action"])
	case "permission", "answer":
		row := d.one(`SELECT j.id,json_extract(j.input,'$.brain.requestKey') AS requestKey,
 j.state,d.prompt,d.request,d.posted FROM jobs j JOIN decisions d ON d.job=j.id
 WHERE j.room=? AND d.id=? AND j.state IN ('running','review') AND d.prompt IS NOT NULL`, room, id)
		if row == nil {
			return nil
		}
		prompt := parse(row["prompt"])
		if prompt["id"] != id {
			return nil
		}
		out := obj{"id": row["id"], "requestKey": row["requestKey"], "match": obj{
			"prompt": prompt, "request": row["request"], "posted": row["posted"],
		}}
		if c["action"] == "permission" {
			if prompt["kind"] == "review" && row["state"] == "review" || prompt["kind"] == "permission" && row["state"] == "running" {
				return out
			}
			return nil
		}
		if prompt["kind"] != "question" || row["state"] != "running" {
			return nil
		}
		answers, ok := c["answers"].([]any)
		questions := items(prompt["questions"])
		if !ok || len(answers) > len(questions) {
			return nil
		}
		for i, raw := range answers {
			answer, q := data(raw), data(questions[i])
			selected, ok := answer["selected"].([]any)
			if !ok || q == nil || q["multiSelect"] != true && len(selected) > 1 {
				return nil
			}
			options := map[string]bool{}
			for _, option := range items(q["options"]) {
				options[text(data(option)["label"])] = true
			}
			for _, choice := range selected {
				if label, ok := choice.(string); !ok || !options[label] {
					return nil
				}
			}
			answer["question"] = q["question"]
			delete(answer, "questionId")
			if q["id"] != nil {
				answer["questionId"] = q["id"]
			}
		}
		out["answers"] = answers
		return out
	}
	return nil
}
