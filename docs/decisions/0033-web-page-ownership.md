# 0033. Keep web behavior with the page that owns it

- Date: 2027-01-01
- Status: Accepted
- Implementation: Implemented
- Adopted via: [#1239](https://github.com/incipienstation/palmagent/pull/1239) on [2027-01-01](https://github.com/incipienstation/palmagent/commit/b4742226639f30f95037297faf97cc2881068693)
- Implementation review: [The import checker requires a public page entry, rejects dependencies between pages and prevents shared controls from importing product code](https://github.com/incipienstation/palmagent/blob/b4742226639f30f95037297faf97cc2881068693/scripts/lib/architecture.mjs)

## Question and constraints

A conversation spans the transcript, message composer, side chat and session controls.
Grouping files by technical kind made those relationships hard to see. Controls could
reach back into product components, and rendering an isolated example could start
cross-tab synchronization. The app must preserve reading position, drafts and session
boundaries while the same controls work in isolation.

## Decision

Adopt page ownership incrementally, starting with Conversation. The app composes
pages through their public entries and starts browser synchronization. Keep a page's
state, history and commands in its model and its views in its UI. The model must not
import product views. Pages cannot import one another.

Keep generic controls and their dependencies in shared code. Product compositions
may use those controls and receive data and actions from their caller. Catalog
examples supply sample data and stay outside the production dependency graph.
Check these boundaries and web import cycles, including type-only imports, in CI.

## Options and rationale

Keeping the flat component and hook directories would avoid a move but leave ownership
implicit. Splitting every action and data type into a separate layer up front would add
entry points without a second consumer. Starting at the page keeps the changes to a
conversation together and gives the app a small entry to import.

## Consequences

A control can be exercised without a signed-in session. Page internals can change together.
A second page that needs the same behavior will require a decision about ownership.
Until other pages move, the app still imports some views directly. Revisit the split
if independent pages repeatedly need the same state transitions or recovery logic.

## Follow-up

The [Conversation entry](../../apps/web/src/pages/conversation/index.ts) covers Task
detail, new chats, side chat and Pinky.
Sharing a conversation UI leaves
[account selection](0002-select-a-provider-account-at-task-start.md),
[separate histories](0005-separate-assistant-conversations.md),
[Pinky turn ownership](0011-pinky-brain.md) and
[worker decisions](0012-pinky-worker-decisions.md) unchanged.

[Inbox](../../apps/web/src/pages/inbox/index.ts), [Settings](../../apps/web/src/pages/settings/index.ts)
and [Spaces](../../apps/web/src/pages/spaces/index.ts) use the same boundary.
Inbox and Spaces provide their own headers to a shared task collection.
The app owns the live task stream and composes the navigation shell.

## References

- Implementation PRs: [#1239](https://github.com/incipienstation/palmagent/pull/1239), [#1248](https://github.com/incipienstation/palmagent/pull/1248)
- Tests: [Import boundaries](../../apps/server/tests/architecture/boundaries.test.mjs), [independent drafts and reading position](../../apps/web/tests/e2e/side-chat.spec.ts), [session reset across tabs](../../apps/web/tests/e2e/session-reset.spec.ts)
- Page integration tests cover [navigation](../../apps/web/tests/e2e/navigation.spec.ts), [Settings](../../apps/web/tests/e2e/settings.spec.ts) and [Space scope](../../apps/web/tests/e2e/spaces.spec.ts).
- Discussion and other evidence: [Web page ownership](../../apps/web/README.md#web-page-ownership)
