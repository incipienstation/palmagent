package owner

import "encoding/json"

func taskStatus(s string) bool {
	switch s {
	case "queued", "running", "awaiting_approval", "awaiting_input", "idle", "archived", "failed", "cancelled":
		return true
	}
	return false
}

func checkAgent(v any) {
	require(v == "codex" || v == "claude" || v == "antigravity", "Unknown agent")
}

// Keep an allowlist at the public boundary. State includes private delivery
// receipts, edit tokens, provider ownership and device identifiers.
func (q queue) snapshot() json.RawMessage {
	messages := []object{}
	for _, m := range q.items {
		if m["status"] == "delivered" || m["status"] == "cancelled" {
			continue
		}
		message := object{}
		for _, field := range []string{"id", "version", "mode", "text", "authoredText", "imageOnly", "replyTo", "skills", "images", "attachments", "settings", "status", "runId", "error", "editingUntil"} {
			if v, ok := m[field]; ok {
				message[field] = v
			}
		}
		messages = append(messages, message)
	}
	view := object{"revision": q.state["revision"], "paused": q.state["paused"], "runId": q.state["runId"], "messages": messages}
	optional(view, "compaction", q.state["compaction"])
	return json.RawMessage(queueJSON(view))
}

// Read metadata and the queue at the same commit. Older rows with only a
// pr_url need the legacy reference parser on the feature listener.
func (o *snapshot) projectTasks(id, status string) []object {
	query := `SELECT t.id AS taskId,t.repo_id AS repoId,t.agent,t.title,t.provider_title AS providerTitle,t.prompt,
		t.pinned_at AS pinnedAt,t.status,t.interrupted,t.session_id AS sessionId,t.session_control AS sessionControl,
		t.skills_json AS skills,t.branch,t.worktree_path AS worktreePath,t.permission,t.model,t.effort,
		t.pr_urls AS prs,t.pr_url AS prUrl,t.pending_input AS pendingInput,t.pending_approval AS pendingApproval,
		t.created_at AS createdAt,t.updated_at AS updatedAt,t.last_activity_at AS lastActivityAt,
		c.context_usage_json AS contextUsage,q.state AS queueState
		FROM tasks t LEFT JOIN task_context_usage c ON c.task_id=t.id
		LEFT JOIN task_message_state q ON q.task_id=t.id WHERE t.origin IS NULL`
	var args []any
	if id != "" {
		query += " AND t.id=?"
		args = append(args, id)
	}
	if status != "" {
		query += " AND t.status=?"
		args = append(args, status)
	}
	rows := o.rows(query+" ORDER BY t.created_at,t.rowid", args...)
	for _, row := range rows {
		checkAgent(row["agent"])
		require(taskStatus(str(row["status"])), "Unknown task status")
		row["interrupted"] = row["interrupted"] == int64(1)
		for key, value := range row {
			if value == nil {
				delete(row, key)
				continue
			}
			switch key {
			case "contextUsage", "sessionControl", "skills", "pendingInput", "pendingApproval":
				row[key] = json.RawMessage(str(value))
			case "prs":
				var refs []json.RawMessage
				check(json.Unmarshal([]byte(str(value)), &refs))
				if len(refs) > 0 {
					row[key] = refs
				} else {
					delete(row, key)
				}
			case "queueState":
				delete(row, key)
				q := loadQueue(value)
				if num(q.state["revision"]) > 0 {
					row["messageQueue"] = q.snapshot()
				}
			}
		}
		require(str(row["prUrl"]) == "" || row["prs"] != nil, "Legacy pull request reference")
	}
	return rows
}
