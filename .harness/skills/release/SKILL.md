---
name: release
description: Prepare, resume, publish, or recover a Palmagent prerelease or stable release using existing release automation and verified artifacts. Use for release intervention, branch promotion, hotfixes, merge-policy or repository-visibility changes; ordinary automatic Preview publication needs no agent workflow.
---

# Release Palmagent

## Entry and approval boundaries

Use [release policy](references/policy.md) for scope, version, branch promotion, hotfixes,
merge policy and visibility. Honor inspection-only requests. Ordinary [delivery](../ship/SKILL.md)
leaves Preview to automation. Use [channels and updates](references/channels-and-updates.md)
for compatibility and settings. Host work follows
[validation environments](../../../docs/STAGING.md) and the relevant operator skill.

A Stable request authorizes preparation through the exact candidate, including reviewed
promotion from `develop` to `main` by merge commit. Other `main` merges and repository
visibility changes require explicit approval. Publish only through protected workflows.

## Resume from evidence

Use `node scripts/release-status.mjs <version>` for remote evidence. Review the relevant
source, changelog, workflow and candidate against the requested scope. Distinguish
preparation, draft, publication, channel activation and installation. Resolve missing or
conflicting evidence before retrying. Preserve authorization across retries within scope.

## Prepare and publish

- [Automatic Preview](references/automation.md#automatic-preview) owns allocation,
  preparation, tagging and standalone publication. Recover the existing workflow under
  its standing authorization. Preserve the scoped App identity and required CI approvals.
  Report missing setup. Never use personal credentials in Actions or bypass protections.
- For Stable, agree on the version and notes. Use
  [App preparation](references/automation.md#stable-app-preparation) and [ship](../ship/SKILL.md)
  for the pinned preparation and reviewed promotion. Follow
  [candidate automation](references/automation.md#candidate-automation) and complete
  [acceptance](references/automation.md#release-checklist) against the reviewed bytes.
  Present version, source, checksum, compatibility impact, checks, limits and producer run.
  [Protected publication](references/automation.md#protected-npm-publication) requires
  the single final `npm-latest` reviewer approval before irreversible actions.

Confirm the intended channel with `release-status.mjs --published` and the reviewed source
and applicable tarball hash. Report release and run URLs, verified identity and uncovered
acceptance. Distinguish scripted, authenticated conversation and fresh-host service tests.
Use isolated native managers for requested plugin or clean-install acceptance. Assess
installed artifacts and runtime health separately.

## Recover

Apply the [recovery rules](references/automation.md#recovery) to the original candidate
and producer run. Never overwrite assets, move immutable tags or republish different bytes
at the same version. A new Stable candidate requires new approval.
