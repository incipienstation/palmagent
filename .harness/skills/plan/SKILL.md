---
name: plan
description: Scope a Palmagent implementation or an explicitly requested plan. General questions and read-only investigations do not need this workflow.
---

# Plan

Identify the affected contracts, proportionate verification, and delivery boundary. A plan-only
request stops before implementation; authorized implementation continues to [start](../start/SKILL.md).

When ownership, persistence, public contracts, permissions or workflow policy change, check
the [decision index](../../../docs/decisions/README.md) and follow replacement links. Cite the
applicable ADRs and the constraints to verify. Flag conflicts with Accepted decisions and
new trade-offs through [adr](../adr/SKILL.md). For implemented proposals, check whether
explicit approval or a reviewed, merged implementation already establishes adoption in
the current scope. Identify any remaining choice. For routine work, give a brief reason in the PR.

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
