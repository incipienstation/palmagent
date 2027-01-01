---
name: plan
description: Scope a Palmagent implementation or an explicitly requested plan. General questions and read-only investigations do not need this workflow.
---

# Plan

Identify affected contracts, proportionate verification and the delivery boundary. Stop for
plan-only requests. Authorized implementation continues to [start](../start/SKILL.md).

## ADR review

For consequential choices, including changes to ownership, persistence, public contracts,
permissions or workflow policy, consult the [index](../../../docs/decisions/README.md)
and [adr](../adr/SKILL.md). Include an **ADR review** in the plan covering applicable
constraints by ADR number, conflicts or replacements, and whether a new record is warranted
and why. Explicitly identify empty categories and any open choices. Flag conflicts before
implementation. For routine work, give the reason for skipping review in the PR.

## Repository boundaries

The private root owns the product version. Public artifacts inherit it. Internal `@palmagent/*`
packages remain private at `0.0.0`. Cross-tier contracts belong in `packages/shared`.
Add packages or apps with their first working slice.

For CLI changes, include operator guidance and compatibility in scope under the
[contract-change workflow](../release/references/channels-and-updates.md#changing-the-cli-plugin-contract).
For skill changes, use [garden](../garden/SKILL.md#skill-sources).

## Rust migration slices

Apply the [migration gates](../../../docs/RUST-MIGRATION.md) and
[architecture policy](../../../docs/ARCHITECTURE.md). Identify the authoritative writer,
public contracts, ports and adapters, retained TypeScript boundary and rollback behavior.
Require a working vertical slice with parity and recovery evidence before transferring ownership.
