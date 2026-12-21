# Architecture decision records

Write a record when a future maintainer would need to know why a choice was made before changing it.
Examples include who owns persisted data, when a session may change accounts, and which versions
must remain compatible. A routine fix can keep its rationale in the PR.

## Index

| Record | Status |
| --- | --- |
| [0001. Record consequential design choices in the repository](0001-record-consequential-design-choices.md) | Proposed |
| [0002. Select a provider account at Task start](0002-select-a-provider-account-at-task-start.md) | Accepted |
| [0003. Start with manual provider account selection](0003-start-with-manual-provider-account-selection.md) | Accepted |
| [0004. Count client-device categories independently](0004-client-device-categories.md) | Proposed |
| [0005. Give Pinky its own conversation history](0005-separate-assistant-conversations.md) | Proposed |
| [0006. Allow manual provider changes in Pinky conversations](0006-switch-accounts-in-pinky.md) | Proposed |
| [0007. Keep Pinky conversation continuity outside Codex history](0007-pinky-codex-history.md) | Proposed |
| [0008. Deliver reminders in their conversation](0008-deliver-reminders-in-their-conversation.md) | Proposed |
| [0009. Remember Pinky’s reply language across conversations](0009-remember-pinky-reply-language.md) | Proposed |
| [0010. Let the Pinky agent choose how to deliver a reply](0010-pinky-agent-delivery.md) | Proposed |
| [0011. Keep Pinky decisions independent of the inference provider](0011-pinky-brain.md) | Proposed |
| [0012. Keep decisions with the delegated Pinky job](0012-pinky-worker-decisions.md) | Proposed |
| [0013. Capture reply images from recorded output links](0013-capture-recorded-reply-images.md) | Proposed |

## Recording a choice

1. **Propose.** Copy the template below into the next numbered file (`NNNN-short-title.md`).
   Cover one question per record and add its title and status to the index. A planning PR can merge
   a **Proposed** record while the choice is open. Link the public issue where the options were explored.
2. **Accept.** When a Palmagent maintainer explicitly agrees to the choice in an issue or PR review,
   link that confirmation and update the record and index to **Accepted**. If the choice is to
   defer work, say what would reopen it.
3. **Supersede.** When maintainers accept a replacement, mark the earlier record **Superseded** in
   both places. Preserve its reasoning and link the two records in both directions.

Track implementation in its issue or PR. Link implementation and verification evidence separately
as they become available. An accepted record can precede both. Keep current behavior in the
owning guide and link to any trade-off it already explains.

## Template

```markdown
# NNNN. Decision title

- Date: YYYY-MM-DD
- Status: Proposed

## Question and constraints

What choice needs review? What must it preserve?

## Decision

What do we propose or accept? If the choice is still open, what remains to be decided?

## Options and rationale

Which alternatives did we consider, and which constraints or trade-offs shaped our choice?

## Consequences

What does the choice cost or enable? What remains open or would prompt reconsideration?

## References

- Discussion and evidence:
- Maintainer acceptance:
- Implementation:
- Verification:
```
