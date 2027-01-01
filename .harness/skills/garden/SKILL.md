---
name: garden
description: Audit documentation, skills, and AGENTS.md for unnecessary or inconsistent context. Propose scoped cleanup, apply confirmed changes, and guide repository or operator skill authoring.
---

# Garden

Audit read-only unless edits are authorized. Identify repeated or conflicting guidance and
propose scoped changes. Preserve distinct requirements and unresolved decisions regardless of age.
Use [plan](../plan/SKILL.md) for authorized changes.

## Recurring workflow feedback

Decide whether the practice applies to other workers. Put shared judgment, authorization and
exceptions in the owning skill. Route through AGENTS.md only when needed for discovery.
Keep personal preferences separate. Save memory only on explicit request.

Implement deterministic work in a script. Reuse existing checks and give each action one entry
point. Keep options in `--help`. Return only new evidence, blockers and recovery details, with
full diagnostics in private logs. Check success, failure and retry for duplicate output and
unintended actions. Avoid repeating script internals in prose.

## Skill sources

- Repository maintenance belongs in `.harness/skills/<name>/SKILL.md`. Use
  `node scripts/sync-skills.mjs --link` for discovery. Claude-specific hooks belong in `.claude/`.
- Operator guidance belongs in `skills/<name>/SKILL.md`, supporting files in `skills/.shared/`,
  and shared metadata in `plugin.json`. Generate plugin copies with `node scripts/sync-skills.mjs`.
  Keep Codex `agents/openai.yaml` platform-specific.
