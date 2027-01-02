package owner

import (
	"encoding/json"
	"regexp"
	"slices"
	"strconv"
)

var pullURL = regexp.MustCompile("^https://github[.]com/([a-zA-Z0-9_.-]+/[a-zA-Z0-9_.-]+)/pull/([0-9]+)")

func pullRefs(row object) []object {
	var refs []object
	if json.Unmarshal([]byte(str(row["pr_urls"])), &refs) == nil && len(refs) > 0 {
		return refs
	}
	url := str(row["pr_url"])
	if m := pullURL.FindStringSubmatch(url); m != nil {
		number, err := strconv.ParseInt(m[2], 10, 64)
		if err == nil {
			return []object{{"url": url, "number": number, "repo": m[1], "status": "open", "checks": "unknown"}}
		}
	}
	return nil
}

// The reply is also the coordinator cache patch. UI notifications must never
// precede the transaction that assigned the slots and revision.
func (o *Owner) editTask(id string, c object) object {
	row := o.one("SELECT status,pinned_at,title,pr_url,pr_urls FROM tasks WHERE id=?", id)
	allow(row != nil, "Task no longer exists")
	now := num(c["now"])
	result := object{}
	switch c["action"] {
	case "pin":
		pinned := c["pinned"] == true
		allow(!pinned || row["status"] != "archived", "Archived tasks cannot be pinned")
		if (row["pinned_at"] != nil) == pinned {
			return result
		}
		result["pinnedAt"] = o.lifecycle([]any{object{"taskId": id, "now": now, "pinned": pinned, "kind": "pin"}})
	case "rename":
		if row["title"] == c["title"] {
			return result
		}
		o.update("UPDATE tasks SET title=?,updated_at=? WHERE id=?", c["title"], now, id)
		result["title"] = c["title"]
	case "order":
		pins := o.rows("SELECT id,pinned_at,updated_at FROM tasks WHERE pinned_at IS NOT NULL AND status<>'archived' ORDER BY pinned_at,id")
		ids := make([]string, len(pins))
		for i, p := range pins {
			ids[i] = str(p["id"])
			now = max(now, num(p["updated_at"])+1)
		}
		target := str(c["targetId"])
		at := slices.Index(ids, id)
		allow(at >= 0 && slices.Contains(ids, target), "Both chats must still be pinned. Refresh and try again.")
		if target != id {
			ids = slices.Delete(ids, at, at+1)
			to := slices.Index(ids, target)
			if c["placement"] == "after" {
				to++
			}
			ids = slices.Insert(ids, to, id)
		}
		changes := []object{}
		for i, task := range ids {
			if task == pins[i]["id"] {
				continue
			}
			slot := pins[i]["pinned_at"]
			o.update("UPDATE tasks SET pinned_at=?,updated_at=? WHERE id=?", slot, now, task)
			changes = append(changes, object{"taskId": task, "pinnedAt": slot, "updatedAt": now})
		}
		return object{"order": ids, "changes": changes}
	case "pulls":
		if oneOf(row["status"], "archived", "cancelled") {
			return result
		}
		refs := pullRefs(row)
		changed := false
		for _, ref := range refs {
			patch := obj(obj(c["patches"])[str(ref["url"])])
			if patch == nil || oneOf(ref["status"], "merged", "closed") {
				continue
			}
			for _, key := range []string{"checks", "status", "branch", "title", "fetchedAt"} {
				if value, ok := patch[key]; ok && value != ref[key] {
					if key != "fetchedAt" {
						changed = true
					}
					ref[key] = value
				}
			}
		}
		if !changed {
			return result
		}
		o.update("UPDATE tasks SET pr_urls=?,pr_url=?,updated_at=? WHERE id=?", encode(refs), refs[0]["url"], now, id)
		result["prs"] = refs
	default:
		require(false, "Unknown task edit")
	}
	result["updatedAt"] = now
	return result
}
