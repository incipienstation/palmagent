# 0005. Give Pinky its own conversation history

- Date: 2026-12-06
- Status: Proposed

## Question and constraints

People ask Pinky general questions and use it to find work across projects. Starting a
conversation should require zero registered Spaces. Project task lists should reflect
work done in those projects.

## Decision

Give Pinky an independent history, URL namespace and working directory for each new
thread. Let it consult the registered Spaces and their tasks when answering. Keep the
existing session's provider account and permission settings for the turn.

## Options and rationale

The first experiment created a project task for each assistant discussion. That coupled
conversation ownership, working directory and history to a single project. A separate
conversation store allows a thread to span projects and survive changes to their membership.
It also lets Pinky reuse the agent execution and transcript code.

## Consequences

Readers can reopen earlier experimental threads from Pinky. Their original transcripts
stay in place for compatibility. New threads, events and attachments live in the assistant
store. Backups that retain conversation history must cover both stores.

## References

- [Pinky in the user guide](../USER-GUIDE.md#pinky-experimental)
