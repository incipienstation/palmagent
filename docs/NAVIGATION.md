# Back navigation

Page history is owned by `apps/web/src/navigation.ts`. The hash router subscribes
there instead of interpreting browser events independently. An in-app Back arrow
uses the same layer dismissal as browser Back. When a direct link has no previous
Palmagent page, the default fallback is `#/`. The [router](../apps/web/src/router.ts)
opens the task list there on mobile and the new task composer on desktop.
Individual screens can specify another fallback. Plain browser Back can still leave the site.

The [phone navigation bar](USER-GUIDE.md#switch-views-on-a-phone) switches pages.
Returning to a tab can restore a cached conversation reading position. Back, Forward
and fresh conversation links normally open at the latest message. A saved update
checkpoint takes precedence over the tab position.

The installed PWA has one exit floor below the root page. A direct task link gets a root
entry first. Existing page entries survive reloads without another floor. Only
Back at that floor shows the two-second exit hint; page changes and opening a
layer disarm it. Dismissing or replacing the exit hint also disarms it immediately.
On Android browsers with `CloseWatcher`, the root also owns a single native close
watcher. It receives system Back before Chromium's history-skipping policy, even
when a reopened page has never received user activation. Its first close request
explicitly traverses onto the floor; no watcher remains during the exit window,
so the second system Back uses the browser's native exit behavior. If only the
current history entry was restored, the hint opens without an unavailable traversal.
If a retained floor loses its Forward entry, returning rebuilds the missing cover.
Expiry, dismissal, or a foreground return restores one watcher. Page navigation
and open layers destroy it so their existing Back handling takes priority.

Browsers without Android close-request support retain the history fallback. That
fallback cannot guarantee the hint before the first page interaction: Chromium
can skip script-created history on native Back. Desktop Back is not a close
request, so desktop installed windows also retain the history fallback.
The fixed two-second deadline dismisses the hint even if hover/focus has paused
ordinary toast timers. While the hint is visible, the original history entry stays
exposed so the next system Back can leave through the browser's native behavior.
Expiry, dismissal, or continued app interaction restores the existing root entry
with Forward, without pushing a replacement from `popstate`. JavaScript Back at
the start of history is a no-op, not an app-close API; it must never lock navigation.
Backgrounding, freezing, or leaving the document cancels the exit hint without
traversing history. Returning to a visible document restores the existing root
guard, so each visit starts a fresh two-Back sequence even without a reload.
Page and layer history are retained across these lifecycle transitions.
In-app arrows never request app exit. Browser tests cover history traversal, not
the operating system's PWA window lifecycle.

Task creation replaces the form with its conversation only while that form remains
mounted. A late acknowledgement retains the chosen screen and clears only the
submitted draft values, preserving newer edits.

## Temporary surfaces

Dialog, AlertDialog, Sheet, Drawer, the navigation drawer, Popover, DropdownMenu and Select roots use
`useBackDismiss`. It retains their controlled/uncontrolled open contracts and
lets the primitives handle focus restoration, Escape, scrim and drag dismissal.
Back only requests closure; it never confirms destructive actions. A consumer may
refuse closure during an in-flight save.

One temporary history entry covers all open layers. Back closes the topmost layer
and retains the page; remaining layers reuse the existing cover with Forward.
Never push a replacement cover while handling Back: Chromium can mark the
document's history skippable and bypass both Settings and the exit floor.
Closing through the UI removes the cover before a queued page navigation runs.
Forward does not reopen dismissed surfaces. Reload steps back from the old cover before restoring any update
checkpoint, whose open surfaces reuse that cover when they register again.

Nested primitive surfaces inherit a higher priority through React context. The inline
terminal, side chat and Pinky reply composer use priority 50. Settings and
repository-picker subpages use 150, between their containing surface (100)
and nested overlays (200). Folder browsing
uses 160 to retrace visited directories before returning to repository search.
Registration cleanup is deferred to a microtask so StrictMode remounts and
menu-to-dialog transitions do not accumulate entries.

## Audited surfaces

| Surface | Back behavior |
| --- | --- |
| Navigation drawer | Close, retaining the underlying page |
| Coding accounts, Security, Space settings, Repository search paths, Updates, Performance metrics | Return to the [Settings overview](USER-GUIDE.md#find-a-setting), then close |
| Spaces, All Spaces and individual Space pages | Return through page history. With no prior page, the Space Back arrow opens Spaces on mobile or All Spaces on desktop |
| Repository picker → browse / manual path | Return to search; browsing first retraces visited folders |
| Session details and pull-request sheets | Close, retaining the conversation |
| Rename dialog, image and diagram previews | Dismiss; pending saves retain their close guard |
| Cancel/archive/sign-out/terminate confirmations | Dismiss without performing the action |
| Composer configuration, attachment menus, skill and delivery popovers, queue editor | Dismiss the top surface, retaining drafts |
| Model/effort/permission/terminal selectors | Dismiss without navigating away |
| Embedded conversation terminal | Return to the conversation without terminating its shell |
| [Side chat](USER-GUIDE.md#side-questions-in-codex) | Hide the panel and keep its conversation and draft |
| [Pinky](USER-GUIDE.md#pinky-experimental) reply composer | Return to the chat draft when a reply is selected, no queue edit is open and the composer is idle |
| Standalone Terminals, Agents (including old Usage links), Routines, New task, conversation | Return through page history |
| Tooltips, transcript disclosures and tabs within a view | Remain local controls without adding page history |
| Native browser confirmation and file pickers | Remain browser-owned |

`back-navigation.spec.ts` covers browser and emulated standalone sequences,
nesting, direct links, reloads, Forward, ordinary dismissal cleanup and root exit.
`native-exit.spec.ts` uses the real Chromium CloseWatcher with trusted Escape
close requests (the desktop equivalent of Android's system Back close request).
Its cold-launch and timeout checks use passive CDP reads and assert that user
activation stays false; Playwright evaluation and locator helpers can otherwise
hide the original failure by granting activation. These checks do not emulate
the Android OS closing its app window.
Nested Settings checks also use Chromium's browser Back path through a mouse
Back-button release without a new pointer activation, including a modeled update
checkpoint reload. JavaScript history traversal alone cannot detect native
history skipping.
Image-preview Back also runs in `image-rendering.spec.ts`. Native Android system
exit and iOS edge gestures still require device testing; desktop Chromium's
standalone emulation verifies application history behavior, not OS integration.
