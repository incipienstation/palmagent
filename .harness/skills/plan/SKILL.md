---
name: plan
description: Scope a Palmagent implementation or an explicitly requested plan. General questions and read-only investigations do not need this workflow.
---

# Plan

Identify the affected contracts, proportionate verification, and delivery boundary. A plan-only
request stops before implementation; authorized implementation continues to [start](../start/SKILL.md).

## ADR review

For consequential design changes, including changes to ownership, persistence, public contracts,
permissions or workflow policy, check the [decision index](../../../docs/decisions/README.md)
and follow replacement links. Include all three entries in the plan's **ADR review** section.

1. **Applicable decisions.** Cite each ADR by number and list the constraints the design must
   satisfy. State explicitly if none apply.
2. **Conflicts and replacements.** State whether the design conflicts with any Accepted ADR
   and whether any decision needs to be superseded. Name the affected ADRs and any open choice.
3. **New ADR.** Say whether a new record is needed and explain why. Reuse an existing record
   when it covers the choice.

Use [adr](../adr/SKILL.md) to flag conflicts and new trade-offs before implementation. For
implemented proposals, check whether explicit approval or a reviewed, merged implementation
establishes adoption in the current scope. Only an Accepted replacement supersedes an Accepted
decision. For routine work, skip this section and give a brief reason in the PR.

## Repository boundaries

The root `palmagent` package is private and owns the product version; generated public artifacts
inherit it. Internal packages use `@palmagent/*` and remain private at `0.0.0`.
Cross-tier contracts belong in `packages/shared`. Add packages or apps with their first working slice.

For CLI changes, include affected operator skills and compatibility requirements from the
[CLI/plugin contract-change workflow](../release/references/channels-and-updates.md#changing-the-cli-plugin-contract).
For skill edits, use [skill source guidance](../garden/SKILL.md#skill-sources).

## Rust migration slices

For backend migration into Rust, apply the [migration gates](../../../docs/RUST-MIGRATION.md)
and the [architecture policy](../../../docs/ARCHITECTURE.md). Identify the authoritative
writer, public contracts, ports/adapters, retained TypeScript boundary and rollback behavior
before changing ownership. Deliver a working vertical slice with parity and recovery evidence;
do not treat a source-language port or passing layer check as completed product migration.
