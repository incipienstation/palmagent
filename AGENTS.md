# AGENTS.md

Guidance for coding agents maintaining the Palmagent repository.

## Context and scope

- Reuse unchanged guidance across stages and checkouts. Load only relevant skills and references.
  Script deterministic work and return only actionable results. Reserve prose for context and
  judgment. Keep full logs outside the repository.
- Link screenshots from the task workspace or session output directory. For self-contained HTML,
  see [conversation previews](docs/USER-GUIDE.md#conversation-previews).
- Write human-facing guidance in `README.md` or `docs/`; keep agent workflow in `AGENTS.md` and skills.
- Route recurring workflow feedback that applies to other workers through
  [garden](.harness/skills/garden/SKILL.md) into the shared harness.
- For consequential design choices, consult the [decision index](docs/decisions/README.md).
  Use the [adr skill](.harness/skills/adr/SKILL.md) to write or review a record.
- For backend changes, follow the [architecture policy](docs/ARCHITECTURE.md) for module and layer
  boundaries. Required CI runs the architecture checker through the server typecheck. Rust migrations also follow
  the [migration gates](docs/RUST-MIGRATION.md).
- Before adding or expanding tests, apply the [test selection policy](.harness/skills/plan/references/testing.md).
- For CI workflow or verification-scope changes, consult the [CI guide](docs/CI.md) and [CI audit](docs/CI_AUDIT.md).

## Product UI

- Make actions discoverable through familiar controls, clear visual states, and direct feedback.
  Prefer improving the interaction over adding persistent instructions for gestures or basic controls.
- Keep gesture shortcuts optional: provide visible, keyboard-accessible controls with accessible
  names. Retain concise labels and feedback needed to understand state, errors, or consequences.
- Embedded previews should preserve the surrounding content's scrolling. Put gestures that compete
  with reading, such as diagram zoom and pan, in an explicitly opened viewer.

## Public safety

Treat every committed byte and commit as public. Never include secrets, personal paths, private
domains, host inventories, production data, transcripts, databases, or private-repository
references. Use explicit placeholders for environment-specific examples.

Describe Palmagent features, visuals and examples in their own terms throughout repository
documentation, including README files, change notes, skills and asset prompts. Omit unrelated
product names, comparisons and design references. Keep external names needed for accurate
integration or dependency instructions, licenses and required attribution. Review changed
prose, captions and links for standalone names that automated wording checks can miss.

## Task routing

Read the relevant skill before its stage or action; load supporting references only as needed.

- Implementation: [plan](.harness/skills/plan/SKILL.md) →
  [start](.harness/skills/start/SKILL.md) → [verify](.harness/skills/verify/SKILL.md) →
  [ship](.harness/skills/ship/SKILL.md).
- Verification-only requests: [verify](.harness/skills/verify/SKILL.md).
- Documentation or instruction cleanup and skill authoring:
  [garden](.harness/skills/garden/SKILL.md).
- Release intervention, version/tag/publication changes, `main` merges, hotfixes,
  merge-policy or repository-visibility changes: [release](.harness/skills/release/SKILL.md).
- Palmagent CLI changes: review affected operator skills and follow the
  [CLI/plugin contract-change workflow](.harness/skills/release/references/channels-and-updates.md#changing-the-cli-plugin-contract),
  including coordinated plugin versions and compatibility checks for breaking changes.
- Host operations: [validation environments](docs/STAGING.md) and the relevant operator skill.
