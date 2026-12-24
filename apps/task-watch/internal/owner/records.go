package owner

import "errors"

func (o *Owner) head(id string) int64 {
	return num(o.scalar("SELECT coalesce(max(seq),0) FROM events WHERE task_id=?", id))
}
func (o *Owner) records(id string, q object) any {
	switch q["kind"] {
	case "item":
		return o.one("SELECT revision,body_json FROM conversation_rows WHERE task_id=? AND seq=? AND body_json IS NOT NULL", id, q["key"])
	case "cursor":
		return o.head(id)
	case "sequenceKeys":
		cursor := o.head(id)
		keys := []int64{}
		for _, r := range o.rows("SELECT seq FROM events WHERE task_id=? AND seq<coalesce(?,?) ORDER BY seq DESC LIMIT ?", id, q["before"], cursor+1, q["limit"]) {
			keys = append(keys, num(r["seq"]))
		}
		return object{"cursor": cursor, "keys": keys}
	case "pageStart":
		row := o.one("SELECT seq,kind FROM events WHERE task_id=? AND seq<? ORDER BY seq DESC LIMIT 1 OFFSET ?", id, q["before"], num(q["limit"])-1)
		if row == nil {
			return 1
		}
		if row["kind"] == "assistant_text" {
			return o.scalar("SELECT coalesce(max(seq),0)+1 FROM events WHERE task_id=? AND seq<? AND kind!='assistant_text'", id, row["seq"])
		}
		return row["seq"]
	case "events":
		field, join := "e.payload_json", ""
		if q["compact"] == true {
			field = "coalesce(c.payload_json,e.payload_json)"
			join = " LEFT JOIN event_compact_payloads c ON c.event_id=e.id"
		}
		return o.rows("SELECT e.id,e.seq,e.task_id,e.kind,"+field+" payload_json,e.ts,t.agent,t.session_id FROM events e JOIN tasks t ON t.id=e.task_id"+join+" WHERE e.task_id=? AND e.seq BETWEEN ? AND ? ORDER BY e.seq LIMIT ?", id, q["from"], q["through"], q["limit"])
	}
	check(errors.New("unknown record operation"))
	return nil
}
