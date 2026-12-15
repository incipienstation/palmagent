# 0009. Remember Pinky’s reply language across conversations

- Date: 2026-12-15
- Status: Proposed

## Question and constraints

How can a user express a usual reply language once and still request a translation or a different language for one answer?

## Decision

The assistant conversation store owns one optional reply-language preference across rooms and provider accounts. An active Pinky turn may remember, replace or forget it on the strength of a request from its current user message. A newer correction takes precedence over an older turn that finishes late. Store the language tag and source ordering. The quoted evidence already belongs to the conversation.

## Options and rationale

A room menu required a separate interaction. Inferring the preference from every message would also change the default during translation or bilingual work. The provider interprets the scope in conversation. A dedicated tool persists a general preference and confirms the write. A scoped request only affects the requested output.

## Consequences

Each turn receives the current preference even after a provider switch. With no saved preference, Pinky follows the language of the conversation. An upgrade carries the previous effective language forward once. Older versions stored browser detection and manual selection in the same field. Fresh installations and explicit resets start with empty reply-language memory. Built-in notices can still use the existing browser fallback. Device locale controls interface text independently.

## References

- [Assistant conversation ownership](0005-separate-assistant-conversations.md)
- [Pinky in the user guide](../USER-GUIDE.md#pinky-experimental)
