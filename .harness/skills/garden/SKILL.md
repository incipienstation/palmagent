---
name: garden
description: Audit documentation, skills, and AGENTS.md for unnecessary or inconsistent context. Propose scoped cleanup, apply confirmed changes, and guide repository or operator skill authoring.
---

# Garden

Audit read-only unless cleanup is authorized. Propose scoped removals of redundant context while
preserving distinct requirements and unresolved decisions. Age or missing implementation does not
make a requirement obsolete. Apply approved cleanup through [plan](../plan/SKILL.md).

## Recurring workflow feedback

When a user asks for a recurring practice, decide whether it applies to other workers. Put shared
rules in the owning skill, with a short AGENTS.md route only when needed for discovery; automate
deterministic checks in existing helpers where useful. A conversational promise or personal memory
does not implement a shared rule. Keep personal preferences separate, and do not save memory unless
explicitly requested. For authorized harness changes, inspect existing behavior, add only the missing
requirement, and verify and ship it through the implementation workflow.

## Skill sources

For skill authoring or edits, use these canonical sources:

- Author repository-maintenance skills in `.harness/skills/<name>/SKILL.md`; add
  `.agents/skills/<name>` and `.claude/skills/<name>` as relative directory symlinks to that source.
  `pnpm plugins:check` validates them. Keep Claude-specific hooks and settings under `.claude/`.
- Author operator skills in `skills/<name>/SKILL.md` and shared references in `skills/.shared/`.
  Run `node scripts/sync-skills.mjs` to update Claude and Codex copies; never edit generated copies
  by hand or add `SKILL.md` under `.shared/`. Edit shared plugin metadata in the root `plugin.json`. The sync
  command generates both native manifests. Keep Codex `agents/openai.yaml` files platform-specific.
