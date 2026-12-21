# 0009. Remember Pinky’s reply language across conversations

- Date: 2026-12-15
- Status: Accepted
- Implementation: Implemented
- Adopted via: [#984](https://github.com/incipienstation/palmagent/pull/984) on [2026-12-15](https://github.com/incipienstation/palmagent/commit/af8d322b0da5b286faa0955440c56ef119f7af37)
- Implementation review: [Reply language changes and resets follow source message order](https://github.com/incipienstation/palmagent/blob/071fada1b37b354c36eb54eb08a5b645fae407f1/apps/server/src/modules/tasks/adapters/outbound/sqlite-tasks.ts#L324-L335)

## Question and constraints

How can a user express a usual reply language once and still request a translation or a different language for one answer?

## Decision

Store one optional reply language in [Pinky storage](../../apps/server/src/composition/pinky.ts)
for the main chat and earlier rooms, across devices and provider accounts. For a general
request, Brain calls `remember_reply_language` with a language tag or a reset and an exact
quote. The [conversation owner](../../apps/server/src/modules/tasks/application/use-cases/task-service.ts)
checks the active run, source key and quote against the current user message.

The [store](../../apps/server/src/modules/tasks/adapters/outbound/sqlite-tasks.ts)
orders writes by message timestamp, room and key. A reset keeps that ordering with an
empty preference so a late retry cannot restore an older language.

## Options and rationale

A room menu required a separate interaction. Inferring the preference from every message
would change the default during translation or bilingual work. Brain must distinguish a
general preference from a one-off request. The quote check verifies the source of the
words. Interpreting their scope still depends on the model.

## Consequences

[Brain](0011-pinky-brain.md) receives the current preference on each new turn and
prioritizes the current request. A [delegated job](../../apps/server/src/composition/pinky-workers.ts)
keeps the language captured with its input. With no preference, Pinky follows the
conversation. Device locale controls the interface independently. Built-in notices can
use the Korean or English browser fallback.

## Follow-up

[#979](https://github.com/incipienstation/palmagent/pull/979) shared a single field for browser detection and manual selection.
The [migration](../../apps/server/src/platform/sqlite/migrations/schema.ts) copied that
effective value once, so the initial value may have come from the browser. Fresh installs
start with empty memory. The [legacy settings endpoint](../../apps/server/src/composition/http-app.ts)
can still save a preference for older clients. [One main chat](0005-separate-assistant-conversations.md)
preserves the shared preference.

## References

- Implementation PRs: [#984](https://github.com/incipienstation/palmagent/pull/984), [#997](https://github.com/incipienstation/palmagent/pull/997), [#1003](https://github.com/incipienstation/palmagent/pull/1003)
- Tests: [Quote checks, stale retries, resets and legacy fallback](../../apps/server/tests/integration/http.test.ts), [Localized controls after an English reply](../../apps/web/tests/e2e/pinky-language.spec.ts)
- [Pinky in the user guide](../USER-GUIDE.md#pinky-experimental)
