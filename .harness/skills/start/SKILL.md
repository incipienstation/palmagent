---
name: start
description: Start Palmagent implementation in a task-owned worktree on feature/* from develop.
---

# Start

Use `node scripts/task.mjs start <slug>` from the primary checkout. For a platform-assigned
worktree, use `node scripts/task.mjs start --managed` there. Respect native lifecycle hooks.
Read only relevant changed guidance. Work in the reported checkout, then [verify](../verify/SKILL.md).
