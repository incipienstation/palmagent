package owner

import (
	"encoding/json"
	"errors"
	"strings"
)

func values(row object, fields string) []any {
	out := []any{}
	for _, field := range strings.Split(fields, ",") {
		out = append(out, row[field])
	}
	return out
}
func (o *Owner) create(row object) {
	const columns = "id,repo_id,agent,title,provider_title,pinned_at,prompt,status,interrupted,session_id,branch,worktree_path,permission,model,effort,pr_url,pr_urls,pending_input,pending_approval,session_control,skills_json,created_at,updated_at,last_activity_at,origin"
	o.exec("INSERT INTO tasks("+columns+") VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", values(row, columns)...)
	if row["pr_url"] != nil {
		o.pullsChanged = true
	}
	if row["status"] == "queued" {
		o.exec(`INSERT INTO task_message_state(task_id,state) VALUES (?, '{"revision":0,"paused":false,"runId":null,"messages":[],"creationReserved":true}')`, row["id"])
	}
}
func (o *Owner) lifecycle(changes []any) any {
	var pinned any
	for _, change := range changes {
		m := obj(change)
		id, now := m["taskId"], m["now"]
		switch m["kind"] {
		case "pin":
			row := o.one(`UPDATE tasks SET pinned_at=CASE WHEN ?1 THEN coalesce(pinned_at,(SELECT max(?2,coalesce(max(pinned_at)+1,?2)) FROM tasks)) ELSE NULL END,updated_at=?2 WHERE id=?3 RETURNING pinned_at`, m["pinned"], now, id)
			require(row != nil, "Task disappeared during lifecycle change")
			pinned = row["pinned_at"]
		case "movePin":
			o.update("UPDATE tasks SET pinned_at=?,updated_at=? WHERE id=?", m["pinnedAt"], now, id)
		case "providerTitle":
			o.update("UPDATE tasks SET provider_title=?,prompt=coalesce(?,prompt) WHERE id=?", m["title"], m["firstPrompt"], id)
		case "rename":
			o.update("UPDATE tasks SET title=?,updated_at=? WHERE id=?", m["title"], now, id)
		case "status":
			o.update("UPDATE tasks SET status=?1,interrupted=?2,updated_at=?3,pinned_at=CASE WHEN ?1='archived' THEN NULL ELSE pinned_at END WHERE id=?4", m["status"], m["interrupted"], now, id)
		case "control":
			o.update("UPDATE tasks SET session_control=? WHERE id=?", m["body"], id)
		case "session":
			o.exec("INSERT INTO task_context_usage(task_id,context_usage_json) SELECT id,NULL FROM tasks WHERE id=? AND session_id IS NOT ? ON CONFLICT(task_id) DO UPDATE SET context_usage_json=NULL", id, m["sessionId"])
			o.update("UPDATE tasks SET session_id=?,updated_at=? WHERE id=?", m["sessionId"], now, id)
		case "settings":
			o.exec(`UPDATE task_context_usage SET context_usage_json=json_set(context_usage_json,'$.stale',json('true'))
   WHERE task_id=?1 AND context_usage_json IS NOT NULL AND EXISTS(SELECT 1 FROM tasks WHERE id=?1 AND model IS NOT ?2)`, id, m["model"])
			o.update("UPDATE tasks SET model=?,effort=?,permission=?,updated_at=? WHERE id=?", m["model"], m["effort"], m["permission"], now, id)
		case "pullRequests":
			o.pullsChanged = true
			o.update("UPDATE tasks SET pr_urls=?,pr_url=?,updated_at=? WHERE id=?", m["body"], m["first"], now, id)
		case "pendingInput":
			o.update("UPDATE tasks SET pending_input=?,updated_at=? WHERE id=?", m["body"], now, id)
		case "pendingApproval":
			o.update("UPDATE tasks SET pending_approval=?,updated_at=? WHERE id=?", m["body"], now, id)
		case "approval":
			o.update("INSERT INTO approvals(task_id,event_id,request_json,decision,decided_at) VALUES(?,?,?,?,?)", id, m["eventId"], m["body"], m["decision"], now)
		default:
			check(errors.New("unknown lifecycle change"))
		}
	}
	return pinned
}

func (o *Owner) discover(paths any) any {
	result := [][2]string{}
	for _, r := range o.rows(`SELECT r.path,r.id FROM json_each(?) wanted JOIN repos r ON r.rowid=(
 SELECT rowid FROM repos WHERE path=wanted.value ORDER BY created_at DESC,rowid DESC LIMIT 1)`, encode(paths)) {
		result = append(result, [2]string{str(r["path"]), str(r["id"])})
	}
	return result
}
func (o *Owner) catalog(m object) any {
	switch m["kind"] {
	case "registerIfAbsent", "register":
		if m["kind"] == "registerIfAbsent" {
			if current := o.one(`SELECT id,name,path,CASE vcs WHEN 'none' THEN 'none' ELSE 'git' END vcs,default_base_ref defaultBaseRef,created_at createdAt FROM repos WHERE path=? ORDER BY created_at,rowid LIMIT 1`, m["path"]); current != nil {
				return current
			}
		}
		o.exec("INSERT INTO repos(id,name,path,vcs,default_base_ref,created_at) VALUES(?,?,?,?,?,?)", values(m, "id,name,path,vcs,defaultBaseRef,createdAt")...)
	case "setBaseRef":
		o.exec("UPDATE repos SET default_base_ref=? WHERE id=?", m["baseRef"], m["id"])
	case "remove":
		id := m["id"]
		busy := o.scalar(`SELECT EXISTS(SELECT 1 FROM tasks WHERE repo_id=?1 AND status!='archived') OR EXISTS(SELECT 1 FROM routine_runs x JOIN routines r ON r.id=x.routine_id WHERE r.repo_id=?1 AND (x.status='running' OR x.dispatch_json IS NOT NULL))`, id)
		require(busy == int64(0), "Space has active work")
		for _, statement := range []string{
			"DELETE FROM events WHERE task_id IN (SELECT id FROM tasks WHERE repo_id=?)",
			"DELETE FROM approvals WHERE task_id IN (SELECT id FROM tasks WHERE repo_id=?)",
			"DELETE FROM tasks WHERE repo_id=?",
			"DELETE FROM routine_runs WHERE routine_id IN (SELECT id FROM routines WHERE repo_id=?)",
			"DELETE FROM routines WHERE repo_id=?",
			"DELETE FROM repos WHERE id=?",
		} {
			o.exec(statement, id)
		}
	default:
		check(errors.New("unknown catalog operation"))
	}
	return nil
}
func (o *Owner) subscription(m object) any {
	switch m["kind"] {
	case "save":
		o.exec("INSERT INTO push_subs(endpoint,subscription_json,created_at) VALUES(?,?,?) ON CONFLICT(endpoint) DO UPDATE SET subscription_json=excluded.subscription_json", m["endpoint"], m["body"], m["now"])
	case "delete":
		o.exec("DELETE FROM push_subs WHERE endpoint=?", m["endpoint"])
	case "list":
		out := []string{}
		for _, r := range o.rows("SELECT subscription_json FROM push_subs") {
			out = append(out, str(r["subscription_json"]))
		}
		return out
	default:
		check(errors.New("unknown subscription operation"))
	}
	return nil
}
func (o *Owner) files(m object) any {
	const columns = "a.id,a.task_id taskId,a.media_type mediaType,a.size,a.digest,a.unused_since unusedSince,a.expired_at expiredAt"
	task, id := m["taskId"], m["id"]
	switch m["kind"] {
	case "get":
		return o.one("SELECT "+columns+" FROM attachments a WHERE task_id=? AND id=?", task, id)
	case "digest":
		return o.one("SELECT "+columns+" FROM attachments a WHERE task_id=? AND digest=?", task, m["digest"])
	case "publish":
		require(len(o.pending) > 0, "Attachment change requires a transaction")
		return o.publishFile(m)
	case "prune":
		o.pruneFiles(obj(m["policy"]), num(m["now"]))
		return nil
	case "inventory":
		return o.rows("SELECT " + columns + ",t.status,t.updated_at updatedAt FROM attachments a JOIN tasks t ON t.id=a.task_id")
	case "deliveredImage":
		return o.scalar("SELECT attachment_id FROM delivered_images WHERE task_id=? AND source_path=? ORDER BY id LIMIT 1", task, m["path"])
	case "references":
		history, pending := []string{}, []string{}
		for _, row := range o.rows("SELECT attachment_id FROM delivered_images WHERE task_id=?", task) {
			history = append(history, str(row["attachment_id"]))
		}
		collect := func(query string, refs []string) []string {
			for _, row := range o.rows(query, task) {
				if row["refs"] == nil {
					continue
				}
				var entries []object
				check(json.Unmarshal([]byte(str(row["refs"])), &entries))
				for _, entry := range entries {
					if id, ok := entry["id"].(string); ok {
						refs = append(refs, id)
					}
					for _, frame := range list(obj(entry["video"])["frames"]) {
						if id, ok := obj(frame)["id"].(string); ok {
							refs = append(refs, id)
						}
					}
				}
			}
			return refs
		}
		history = collect("SELECT json_extract(payload_json,'$.attachments') refs FROM events WHERE task_id=? AND kind='status'", history)
		pending = collect("SELECT json_extract(m.value,'$.attachments') refs FROM task_message_state q,json_each(q.state,'$.messages') m WHERE task_id=? AND json_extract(m.value,'$.status') NOT IN ('delivered','cancelled')", pending)
		return object{"history": history, "pending": pending}
	}
	require(len(o.pending) > 0, "Attachment change requires a transaction")
	switch m["kind"] {
	case "insert":
		o.exec("INSERT INTO attachments(id,task_id,media_type,size,digest) VALUES(?,?,?,?,?)", values(m, "id,taskId,mediaType,size,digest")...)
	case "lifecycle":
		o.exec("UPDATE attachments SET unused_since=?,expired_at=? WHERE id=?", m["unusedSince"], m["expiredAt"], id)
	case "registerDelivery":
		o.exec("INSERT INTO delivered_images(task_id,source_path,attachment_id) VALUES(?,?,?) ON CONFLICT DO NOTHING", task, m["path"], id)
	case "delete":
		o.exec("DELETE FROM attachments WHERE id=?", id)
	default:
		check(errors.New("unknown attachment operation"))
	}
	return nil
}
