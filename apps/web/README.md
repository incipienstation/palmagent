# @palmagent/web

Mobile-first, **installable** PWA that uses **REST for conversation history and
controls, and SSE for task state and live updates**. React + Vite + TypeScript, service worker via
`vite-plugin-pwa` (Workbox). The event log renders normalized `AgentEvent` records. Account-limit views
follow each provider's quota structure.

## UI stack (shadcn Rhea)

Tailwind CSS v4 (`@tailwindcss/vite`, [PDS colors](#palmagent-design-system-colors) in `src/design-system/`) with
**vendored shadcn/ui components** in `src/shared/ui/` (Radix primitives +
`cva`/`tailwind-merge`, `cn()` in `src/shared/lib/utils.ts`, `@/*` path alias,
`components.json` for the shadcn CLI). The repository picker uses a responsive
`vaul` drawer that centers on desktop. Transient feedback uses Sonner. Most icons come from
`lucide-react`. Pinky's GitHub activity indicator uses `@primer/octicons-react`.
Components are sized mobile-first (44px tap targets). Add new ones with `pnpm dlx shadcn@latest add <name>` or by hand in
the same style. Gotcha to keep: Radix `Select` inside a `<form>` echoes a stale
`""` through `onValueChange` when value + items land in the same render — keep
the `v && set…(v)` guards.

The CLI uses `radix-rhea`. Components use rounded surfaces, filled inputs and visible
focus rings with Palmagent's theme colors, system font and mobile control sizes.
[PDS foundations](#using-pds-in-the-app) generate the radius and spacing scales.
`src/index.css` maps radius roles to Tailwind utilities. When refreshing components,
merge the visual changes and retain Back handling, non-modal menus, drawer scrolling,
composer refs and draft continuity.

## Run

The browser uses [shared HTTP types](../../packages/shared/src/http-routes.ts).
On Linux, install [Go](../task-watch/go.mod) for the development backend.

```bash
# 1. backend (separate terminal) — serves /api on :4000
pnpm dev                                  # = nx run @palmagent/server:dev

# 2. this app — dev server on :4200, proxies /api -> :4000
pnpm --filter @palmagent/web dev

# checks / production build
pnpm typecheck                            # whole workspace, incl. this project
pnpm --filter @palmagent/web build # emits dist/ + service worker + manifest
pnpm --filter @palmagent/web preview
```

The default proxy target is the internal loopback server. Point it at another
environment with an HTTPS URL such as `API_PROXY=https://api.example.invalid`;
plaintext proxy targets are accepted only on loopback.

## QA harness (Playwright)

A **headless, isolated** E2E harness. It builds the app and runs it against a
**hermetic mock backend** (`tests/mock-server.mjs` serves a private copy of `dist/` + answers
`/api` over the real SSE+REST wire contract from `tests/fixtures.mjs`) — no real
dispatcher, no `claude`/`codex` CLI — on a **Galaxy S25 mobile viewport**. It exists
to stop the recurring mobile-layout regressions (Radix ScrollArea horizontal
overflow, the `100dvh` viewport scroll-lock, FAB/`--banner-h` overlap) from
shipping again.

```bash
# one-time: fetch the browser
pnpm --filter @palmagent/web exec playwright install chromium

pnpm --filter @palmagent/web test:e2e          # build + run (the gate)
pnpm --filter @palmagent/web test:e2e:update   # refresh visual baselines
```

Each run owns two OS-assigned loopback ports and an immutable build snapshot, so
other worktrees' servers cannot be reused accidentally. The service-worker check
owns a separate writable snapshot; update simulation never edits the build used
for packaging. Both runners stop their servers and remove snapshots on completion. Browser failure
artifacts remain under a separate `test-results/<run-id>/` directory for each run.
Build before running against existing output or passing Playwright filters:

```bash
node apps/web/scripts/run-e2e.mjs --grep 'draft'  # from the repository root
```

- Tests in `tests/e2e/*.spec.ts` protect observable contracts: drafts survive
  navigation, keyboard focus returns, controls remain reachable, content fits
  the viewport, and overlays do not cover input. Assert those outcomes instead
  of incidental copy, exact styling dimensions, or internal component structure.
  Keep exact values when they define a contract, such as a minimum touch target
  or text contrast; read brand expectations from the shared palette.
- Run shared behavior once. Add viewport, theme, or input variants only when
  they exercise a distinct failure mode. Remove duplicate flows and tests that
  merely recheck the test framework.
- Use **visual snapshots** (`toHaveScreenshot`) only for a specific rendering
  regression that behavioral assertions cannot adequately capture. Prefer a
  focused region to a whole-screen baseline. Retained baselines live in
  `tests/e2e/*-snapshots/`; regenerate only for intentional changes and inspect
  the diff. A screenshot of the current design is not itself a stable contract.
- Diagnostic screenshots without baseline comparisons are opt-in via
  `VISUAL_REVIEW_DIR=/path/to/review-output`. Normal runs still capture failures
  and execute visual snapshot assertions.
- The repository's `pnpm verify` gate runs this suite and the service-worker
  update smoke before a PWA change can be delivered.
- Read-only tests share a mock server and use up to two workers. Rename and pin tests run
  sequentially on a separate server, so their requests and cleanup cannot change
  other tests' fixtures. Add any other suites that mutate backend fixtures to
  `statefulSpecs` in `playwright.config.ts`. The runner supplies both server URLs;
  the global worker limit is two. Project assignment does not change snapshot paths.
- Baselines are generated on Linux (`*-linux.png`); regenerate on the same OS the
  gate runs on (this host / CI).

## Features

The root route (`#/`) opens the task list on mobile and the composer on desktop.
Use **New task** at the bottom of the phone drawer or **+** beside task search.
See [phone navigation](../../docs/USER-GUIDE.md#switch-views-on-a-phone),
[desktop session navigation](../../docs/USER-GUIDE.md#switch-sessions-on-desktop)
and [Back behavior](../../docs/NAVIGATION.md).

1. **Dispatch** (`#/new`) — [choose a Space and coding account](../../docs/USER-GUIDE.md#start-a-chat).
   The composer offers model, effort, permission and worktree settings where supported.
   The **+** menu offers Camera, Photos, Videos and Files. Send creates the task via `POST /api/tasks`.
2. **Tasks** (`#/tasks`) — a shared SSE stream supplies live task snapshots and changes.
   On a phone, switch between **Status** and **Space** to regroup the current results.
   On desktop, response requests appear above the Space groups. Use a row's **⋮ → Rename**
   to change its session name. Open **Spaces** to search connected folders or add a Space.
3. **Task detail + steer** (`#/task/:id`) — scoped `GET /api/stream?task=:id`;
   virtualized event log (coalesced assistant deltas, tool calls/results, and turn results),
   composer Send/Stop controls, and an editable persistent queue.
   See [Message controls](#message-controls) for delivery and editing. Cancel and Archive
   remain in the task menu. Open **Task actions → Session details** for session
   configuration, pull requests and supported shell handoffs. The task status and
   local-control notices remain visible in the conversation.
4. **Session usage** — Session footers for Claude and Codex show remaining context as a circular
   gauge and percentage beside account allowances. **Usage details** shows the
   latest reported used/total tokens, its timestamp, and **Compact context**.
   Context readings survive reloads and local-session previews independently of
   loaded conversation history. Missing capacity stays unknown; compaction and
   model changes wait for a new provider reading instead of assuming zero usage.
   Account limits show remaining account allowance and reset
   countdowns in aligned columns, including while idle or previewing a local session. When available,
   Claude shows 5-hour, weekly, and model-specific windows; Codex keeps its named quota buckets
   and reported window lengths. Details show additional windows and available
   credits/extra usage. These are shared account limits, not session token totals.
   Reads are cached per provider home for five minutes. Missing data stays unknown;
   a passed reset time waits for a new report instead of assuming a full allowance.
   The server asks the installed CLI for account limits without starting a model
   turn or reading credentials itself. Claude's `get_usage` control request is
   experimental; unsupported CLI responses and failed reads show an unavailable
   state. Codex uses the app-server `account/rateLimits/read` request.

The detail header's **⋮ → Rename** opens the same editor. Names are saved in
Palmagent and synchronized across connected screens, including for running and
local sessions. Renaming keeps the original prompt, native CLI session, and activity
order intact.

## Experimental Arcade mode

Enable **Settings → Experimental → Arcade mode** to play games while your agent
works. Arcade currently includes Scrap Survivor, a Phaser survival prototype.
The mode is off by default and remembered on this device; game entry points appear
only while it is enabled. A valid
new message, follow-up, steer, or explicit queued-message Send opens the game as
soon as submission starts, without waiting for the server. Editing or adding a
queued message does not open it. The **Arcade** navigation button and **Open arcade** conversation button
also open it manually. Assets warm up while the experiment is enabled; first-time
network loading can still delay the arena. The conversation, draft, and game stay
mounted when a new conversation receives its server ID.

Move with WASD, arrow keys, or a drag anywhere on the arena. A translucent joystick
rests near the bottom as a visible control, follows the drag, and centers on release.
Weapons fire automatically. Collect green scrap to level up and choose one of three
upgrades while combat pauses. Bolts gain triple fire and then piercing fans;
orbiting blades and chain lightning add different attacks. Reactor, magnet, and
movement upgrades also restore hull. Three enemy behaviors escalate until the
Warden arrives at 2:30. Defeat it to finish the expedition, or try again if hull
runs out. A new send starts a fresh expedition if the previous one ended.

**Back to chat**, Close, Escape, or Back preserves progress. Closing the game or
putting the app in the background pauses combat; background returns require
**Continue playing**. A new message resumes the saved expedition. The associated
task's questions and approvals pause play with a choice to return or continue;
completion and reconnect status stay visible. Failed or unconfirmed sends pause
play and offer a return to the existing delivery/retry controls without resending.

Runs save locally every second and on closing/backgrounding. An abrupt browser
termination can lose the last second. Progress is not synchronized across devices.
The previous Scrap Scout and Echo Garden saves remain untouched. Restart requires
confirmation; closing destroys the engine. The joystick is keyboard-focusable;
arrow keys and WASD remain available alongside touch dragging. The prototype has
no sound or permanent progression system.

## Sent attachments

<a id="sent-image-attachments"></a>

Image attachments appear in your message and open in the existing enlarged
viewer. General files appear with a filename and download control. Video attachments open a player with playback controls. They remain
available after reload, on other signed-in devices, after a server restart, and after archiving the conversation. Older attachments are not
migrated. Each message accepts up to eight attachments. PNG, JPEG, GIF, and WebP
images are prepared to fit 4.5 MiB each. MP4, WebM, and MOV videos must be playable
in your browser and no larger than 20 MiB each; all attachments must fit the shared
request limit. General files accept any format up to 256 MiB each and are downloaded
as binary data, never rendered as active page content. Trim or compress attachments
if they exceed these limits.

General files are staged privately on the execution host for Claude or Codex to
read with their tools during the receiving turn. Temporary copies are removed when
the provider exits; the durable original remains available in conversation history.

The original video is retained for playback. Claude and Codex receive up to eight
frames sampled across its duration, with timestamps. Audio and motion between
frames are not sent. Frame preparation happens in your browser and requires no
server video tools.

The server keeps attachment files under `attachments/<database-filename>/` beside its
SQLite database. Back up both the database and that directory while the server is
stopped. Queue and history records contain attachment references; media bytes are
loaded for delivery or when editing a queued message. Duplicate content is shared
within a task. Files are private to the service account and served through
authenticated task-scoped endpoints with no offline cache. Archiving preserves
attachments by default; permanently removing the Space removes them with its tasks.
Unused attachments, including removed or replaced queue attachments, are collected after
a grace period. History references and queued, editing, rejected, or unconfirmed
messages protect their attachments from unused-file cleanup. Cleanup runs at startup,
after permanent Space deletion, and hourly while the server is running.

Storage limits are installation settings in the **server service environment**;
restart the service after changing them:

| Setting | Default | Meaning |
| --- | --- | --- |
| `ATTACHMENT_MAX_BYTES` | `1073741824` (1 GiB) | Maximum attachment-directory bytes; includes files awaiting cleanup. |
| `ATTACHMENT_MIN_FREE_BYTES` | `268435456` (256 MiB) | Free disk space to leave available when accepting an attachment. |
| `ATTACHMENT_UNUSED_GRACE_HOURS` | `24` | Hours since an attachment was first observed unused before removal; minimum 1. |
| `ATTACHMENT_RETENTION_DAYS` | `0` (disabled) | Optional expiration for images in archived conversations. |

For example, set `ATTACHMENT_RETENTION_DAYS=90` to expire archived images after
90 days since that conversation's last update. Active conversations and pending
or recoverable messages are exempt. Enabling retention also applies to existing
archived conversations with stored attachments. Expired images show **Image expired**;
the message remains, but the bytes cannot be recovered by disabling retention.
Old messages without stored attachments are not migrated.

A limit blocks new image writes with an actionable error; it does not evict
conversation images to make room. Existing images remain readable, and sending
text remains available. Exact duplicates already stored for that conversation do
not consume another allocation. Atomic repairs also require room for a temporary
copy. If usage already exceeds a newly lowered limit, free space or raise the limit
before retrying uploads. Check the directory and filesystem when an upload is rejected;
cleanup may take up to an hour beyond the grace or retention period.

The disk reserve checks available space before a write; other processes can still
consume it concurrently. It is not a filesystem quota or a backup. Keep monitoring
the volume and back up the database and attachments together.

## Output detail

Agent replies render Markdown images with relative file paths or URLs such as
`![Preview](https://example.invalid/preview.png)`. Tap an image or embedded tool
image to open a larger view; choose **Actual size** to pan across its full resolution.
An image wrapped in a Markdown link keeps that link.
In the image viewer, **Download image** saves local previews and conversation
attachments in their original format. Local previews retain their filename;
images without one use `image` plus the format extension. External images offer
**Open original image** so you can save them using the browser.
The authenticated task image endpoint checks for a saved copy keyed by message
and path before reading the original. See [conversation previews](../../docs/USER-GUIDE.md#conversation-previews)
for capture timing, supported formats, size limits and session output directories.
Relative paths resolve from the task's working directory. Local image paths,
including absolute paths and `file:` URLs, ordinarily remain inside that directory or
the registered session output directory after symlink resolution. On Linux, a saved
assistant reply can also authorize capture of its exact image links under `/mnt/data/`;
those files must be owned by the application user and have no symbolic or hard links.
Pinky retains worker result images before composing the conversation reply.
SVG files and unrelated temporary paths are excluded. Missing or unsupported images display
their description. The app does not cache previews for offline use.

See [Read a conversation](../../docs/USER-GUIDE.md#read-a-conversation) for progress
classification and access to the original execution records. Collapsed Activity
shows the summary or running step. Individual tool failures appear on their steps.
Run errors have one expandable notice per run. Earlier errors use neutral
styling after a follow-up or a successful terminal result. This preserves the diagnostic
record without claiming that every cause was resolved.
Questions, approval requests, final answers and reply images stay visible.

## How it talks to the backend

- **Contracts come from `@palmagent/shared`** (`AgentEvent`, `TaskState`,
  `Permission`, `Repo`, REST DTOs, `SseFrame`, and shared branding). Nothing is
  redefined. Type-only imports are erased by esbuild; shared intentionally uses
  source exports, so it needs no separate build step here.
- **`EventSource`, not fetch streaming.** Each task-stream connection sends a task snapshot
  with a durable event boundary. Task detail loads any gap through that boundary
  from bounded REST history pages, then applies only events produced after the
  stream subscribed. The per-task `seq` in each SSE `id:` orders live deltas;
  persisted events and Activity details stay on REST. The inbox requests
  `snapshots=1` to omit event bodies. The inbox also requests `taskChanges=1` to receive
  changed and removed Tasks after its initial snapshot. Reconnecting restores the full list.
- **Transcript rendering:** `GET /api/tasks/:id/history` returns the latest page;
  `?before=:seq` loads earlier pages. Pages target 200 events and include whole
  assistant messages so Markdown is never split at a page boundary. Compact pages
  and live SSE frames retain Activity summaries while deferring tool inputs and
  outputs; expanding a summary loads its details from REST. Reconnect gaps use
  bounded `GET /api/tasks/:id/history/changes` pages. The product [Message](src/design-system/product/Message.tsx)
  lays out replies, user bubbles and galleries. MessageScroller shares the Radix viewport with React
  Virtuoso. Virtuoso owns row measurement, prepend anchors, and scroll checkpoints;
  the adapter follows output after measurement and pauses for reading or Trace
  disclosure. Trace expansion survives scrolling out of view. Streamdown renders
  Markdown and memoizes completed streaming blocks, preserving the app's code,
  diagram, image, and link handling. Live deltas publish once per animation frame.
  Task snapshots reuse unchanged rows, and the inbox retains its search and
  reading position across navigation.
- **Client caching:** repositories and routines reuse successful reads in memory for
  30 seconds; usage and routine runs for 10 seconds. Concurrent reads share a
  request. Mutations invalidate before and after the request, including failed
  requests with uncertain outcomes; other tabs receive invalidation signals.
  Foreground and online transitions expire REST reads and refresh mounted views. Reconnect snapshots revalidate
  usage and run history. Authentication, settings, discovery, filesystem checks,
  and live task state always reach the network. Routine run history and terminal
  lists refresh from inbox `read-change` events, including initial connection and
  reconnect recovery. Terminal output continues to use WebSocket.
- **Resource subscriptions:** agent installations and provider account limits share
  `/api/agents/stream` for authenticated SSE invalidations and REST snapshots. Task account limits share the scoped conversation stream. Mounted
  views subscribe; navigation and session reset close the streams. Invalidations during an active read coalesce into a trailing read.
  Browsers do not poll these resources. The server shares external CLI reads across
  subscribers: installation discovery refreshes every minute, account limits at
  their five-minute cache expiry, and both stop refreshing when unobserved.
  CLI update completion notifies immediately. Terminal registry file events carry
  changes from independent hosts; periodic server reconciliation remains a repair
  mechanism for lost notifications and unexpected process death.
- **Conversation history:** REST returns the latest whole-message page and older
  pages on demand. Compact and full history variants share a per-task TanStack
  Query infinite cache retained for up to five minutes, within a five-conversation /
  4 MB serialized budget. Returning shows cached messages immediately; REST fills
  any gap to the new stream boundary, and SSE carries only new events. Activity
  details load on expansion and then remain in a separately bounded cache. Oversized inactive
  conversations drop their oldest pages first. Authentication changes
  clear response and transcript caches.
- **Service worker:** only the app shell is precached, with an offline navigation
  fallback. API responses are never persisted or served as offline successes;
  an offline first load cannot authenticate. Upgrading removes the legacy API
  cache. HTTP API responses use `no-store`; fingerprinted assets remain immutable.

## Cache policy coverage

| Surface | Policy |
| --- | --- |
| Hashed JS, CSS, icons | Workbox precache; hashed HTTP assets immutable |
| HTML, service worker, manifest | HTTP revalidation; worker update bypasses HTTP cache |
| Auth, push enrollment, task controls, settings | Network; API HTTP responses use no-store |
| Task list and task state | SSE snapshots; no service-worker interception |
| Latest and earlier transcript pages | REST, held in a bounded in-memory TanStack Query cache; Compact defers tool details |
| Expanded Activity details | REST on expansion; bounded TanStack Query cache |
| Live transcript deltas | Scoped SSE sends only post-subscription events; REST fills reconnect gaps; Compact receives summary payloads |
| Repositories (30s), routines (30s), usage (10s), model catalog (5m) | TanStack Query v5 in-memory cache with shared request deduplication and scoped invalidation |
| Skills by task/repository context (10s) | Context-keyed TanStack Query cache; only fetched while the picker is open |
| Routine run history | TanStack Query cache; revalidated on open, routine events, and inbox reconnect |
| Discovery, path validation, filesystem browse | Network so external settings and filesystem changes remain authoritative |
| Account limits | In-memory snapshots invalidated by SSE; provider-scoped server cache owns freshness |
| Markdown rendering | React and Streamdown memoization for mounted messages |
| Theme, output mode, form drafts, selected space | Local preferences, not server response caches |
| Update checkpoints | Existing per-tab IndexedDB handoff, consumed after reload |
| Reading position | Existing bounded page-local navigation state |

## Web page ownership

The web app adopts Feature-Sliced Design one page at a time. The [app](src/app/App.tsx)
and [navigation shell](src/app/AppNavigation.tsx) compose pages through their public entries.
Use direct imports inside a page.

| Entry | Owns |
| --- | --- |
| [Conversation](src/pages/conversation/index.ts) | New chats, Task detail, side chat and Pinky |
| [Inbox](src/pages/inbox/index.ts) | Mobile tasks, the desktop task browser and session switching |
| [Settings](src/pages/settings/index.ts) | Settings sections, security actions, updates and telemetry disclosure |
| [Spaces](src/pages/spaces/index.ts) | Space selection, stable list order and Space tools |

Inbox and Spaces share the [task collection](src/components/TaskCollection.tsx).
Each supplies its own header. The app keeps a single live task stream across route
changes. Pages access [navigation controls](src/navigation-context.ts) without
importing the shell or another page.

- Keep requests, drafts, history and session transitions in the [model](src/pages/conversation/model).
  Put rendering, focus and scrolling in the [UI](src/pages/conversation/ui).
- Keep a control in [shared UI](src/shared/ui) when it works with plain props and
  browser events. Use [product components](src/design-system/product) for behavior
  specific to Palmagent. Keep a single page's behavior on that page.
- Start cross-tab synchronization in [main](src/main.tsx). Supply preferences to
  controls from the app. Storybook examples provide their own values and callbacks.

Run `node scripts/check-architecture.mjs` from the repository root to check import
boundaries and cycles. [ADR 0033](../../docs/decisions/0033-web-page-ownership.md)
explains the scope of the migration.

## Palmagent Design System colors

Use the Tailwind roles in [index.css](src/index.css) for product UI. For example,
use `text-warning` for a warning and `text-status-approval` for a task awaiting approval.
The two currently share a swatch and can change independently. Keep a label or distinct
icon alongside a status color. Use [statusTone](src/lib/status.ts) for task indicators.

- [palette.ts](src/shared/ui/tokens/palette.ts) defines eight color families
  with 11 steps per theme. The suffixes run from 50 (subtle) to 950 (strong).
  Lightness decreases in light mode and increases in dark mode. All families
  share one OKLCH lightness target per step within each theme. The [Tailwind plugin](src/shared/ui/tokens/palette-plugin.ts)
  emits opaque sRGB swatches at build time. Out-of-gamut colors lose chroma
  while retaining the chosen lightness and hue before rounding to 8-bit sRGB.
  The build checks that the resulting lightness is within 0.5 percentage
  points of the target and that each family stays in order.
- [semantic.css](src/shared/ui/tokens/semantic.css) maps roles to swatches in
  each theme and exposes the existing component aliases. Define the foreground
  and fill together for each state, including hover and press.
- [contrast.ts](src/design-system/contrast.ts) lists the pairs used by both
  Storybook and the Settings theme switch browser test. Add new combinations
  here. Normal text needs 4.5:1 and essential non-text indicators need 3:1.
  Check the rendered control too, especially for overlays and custom backgrounds.

Open [Palette](https://pds.palmagent.dev/?path=/story/pds-colors--palette)
to select a swatch with a tap or arrow keys. The inspector reports the actual
hex value and OKLCH coordinates after rounding. Switch between Light and Dark
to compare the same step across themes.

Open [Curves](https://pds.palmagent.dev/?path=/story/pds-colors--curves)
to compare both themes. Pick a family, then tap a step or move with the arrow
keys in either plot. The contrast curve uses a logarithmic axis to show small
differences near the canvas color. Use the separate Contrast story to check
actual foreground and background pairs.

For new status pairs, start with text 600 on fill 50 in light mode and text 700
on fill 100 in dark mode. Check both the rendered controls and their contrast.
Amber uses softer tints, warmer text in light mode and a golden hue on dark
surfaces to distinguish approval from failure. Keep optical corrections in
the scale so every role using that step benefits.

Open [Applied colors](https://pds.palmagent.dev/?path=/story/pds-colors--components)
to try the controls in both themes or [Contrast](https://pds.palmagent.dev/?path=/story/pds-colors--contrast)
to compare the same role in both themes. Search by role or paste its CSS variable.
Filter below-target results or expand the full list. The summary counts every check,
including those outside the current filter.
Keep examples self-contained and use sample data.

The [Pages workflow](https://github.com/incipienstation/palmagent-pds/actions/workflows/pages.yml)
checks `develop` twice an hour and rebuilds when catalog inputs change. Check the
[published source commit](https://pds.palmagent.dev/revision.txt) or select
**Run workflow** in the publishing repository to refresh immediately.
The installer and signed updates use a separate Pages site.

To preview local changes, run Storybook from the repository root.

```sh
pnpm --filter @palmagent/web exec storybook dev --host localhost --port 6006 --no-open
```

Build a static copy with `pnpm --filter @palmagent/web exec storybook build`.

## PDS 0.24 catalog

[Overview](https://pds.palmagent.dev/?path=/story/pds-foundations--overview)
opens first. Search by the example title or the name you import. For example,
`ComposerField` opens Composer and `EditSheet` finds both editing and discard flows.
Use the links below an example to compare related choices.

In [Conversation with side chat](https://pds.palmagent.dev/?path=/story/pds-screens--conversation&args=side:!true),
scroll up in a long reply and use the down arrow to return to the latest message.
Try wrapping a draft in each editor before changing the available width.

**Copy code** copies the current Usage example. If clipboard access is blocked,
select the text in the code block. JSX fragments assume the named components are
imported and application values and callbacks are in scope. For a complete example
with imports, state and focus return, open [ActionMenu](https://pds.palmagent.dev/?path=/story/pds-patterns--action-menu).

| Section | What to look for |
| --- | --- |
| Foundations | Color roles, typography, layout scales and interaction. Start with [Semantic](https://pds.palmagent.dev/?path=/story/pds-colors--semantic) to find a foreground or fill. |
| Components | Content, layout and individual controls. [Item](https://pds.palmagent.dev/?path=/story/pds-primitives--item) lays out a row. [IconButton](https://pds.palmagent.dev/?path=/story/pds-components--icon-button) requires an accessible name. |
| Patterns | [Lists and navigation](https://pds.palmagent.dev/?path=/story/pds-patterns--list-detail), [search and selection](https://pds.palmagent.dev/?path=/story/pds-patterns--search-picker), [loading and recovery](https://pds.palmagent.dev/?path=/story/pds-patterns--view-state), [editing and saving](https://pds.palmagent.dev/?path=/story/pds-patterns--edit-form) and [overlays and viewers](https://pds.palmagent.dev/?path=/story/pds-patterns--content-viewer). |
| Product | Task, Space and conversation components plus responsive screens. Compare [Composer](https://pds.palmagent.dev/?path=/story/pds-product--composer) with a full [conversation](https://pds.palmagent.dev/?path=/story/pds-screens--conversation). |

Use [Select](https://pds.palmagent.dev/?path=/story/pds-components--select) for short choices,
[Picker](https://pds.palmagent.dev/?path=/story/pds-patterns--picker) for detailed options
and [SearchPicker](https://pds.palmagent.dev/?path=/story/pds-patterns--search-picker) for long lists.
[SearchField](https://pds.palmagent.dev/?path=/story/pds-components--search-field) owns the input.
[FloatingSearch](https://pds.palmagent.dev/?path=/story/pds-patterns--floating-controls) positions it above scrolling content.
The [list example](https://pds.palmagent.dev/?path=/story/pds-components--list-item) combines a native list item with Button and Item.
Use [Divider](https://pds.palmagent.dev/?path=/story/pds-primitives--divider) for a new separator.
The existing `Separator` export uses the same component. [Drawer](https://pds.palmagent.dev/?path=/story/pds-components--drawer)
owns responsive panels. Use the `Sheet` aliases together for a supporting sheet with a header,
scrollable body and actions. [Progress](https://pds.palmagent.dev/?path=/story/pds-components--loading)
shows measured work and remaining context. Tabs remains a catalog example.

Use [ViewState](https://pds.palmagent.dev/?path=/story/pds-patterns--view-state) for reads and
[ActionFeedback](https://pds.palmagent.dev/?path=/story/pds-patterns--action-feedback) for a submit or retry.
[Feedback](https://pds.palmagent.dev/?path=/story/pds-patterns--feedback) covers brief notices.
Keep a failed refresh beside the saved results and a failed save beside the draft.

### Review an interaction

The theme follows navigation. Share the address of a [disabled select](https://pds.palmagent.dev/?path=/story/pds-components--select&args=disabled:!true),
a [long viewer title](https://pds.palmagent.dev/?path=/story/pds-patterns--content-viewer&args=longTitle:!true),
a [pending button](https://pds.palmagent.dev/?path=/story/pds-components--button&args=pending:!true),
a [failed refresh](https://pds.palmagent.dev/?path=/story/pds-patterns--view-state&args=state:Refresh+failed)
or a [long draft above the keyboard](https://pds.palmagent.dev/?path=/story/pds-screens--conversation&args=sample:!true;keyboard:!true).
Only predefined settings belong in story arguments. Keep typed text, attachments and accounts local.

- On phones, open **Preview controls** to change the screen state. The keyboard toggle
  reduces the available height. Verify input methods on a device before changing focus behavior.
- Use **View in context** in Composer to check wrapping in a task, a new task,
  [side chat](https://pds.palmagent.dev/?path=/story/pds-screens--conversation&args=side:!true)
  or [Pinky](https://pds.palmagent.dev/?path=/story/pds-screens--pinky). Only an existing
  task offers a delivery menu. Hold the send button or press Arrow Down to choose Queue.
- Attach a sample file, switch the dock to **Question and queue** and return to **Queue**.
  Check that the original text and file are still there. In Pinky, answer a request
  while drafting another message.

Keep public IDs stable when reorganizing examples. Register each entry in the
[catalog](src/design-system/catalog.ts) in sidebar order. List searchable implementation
names after the display title. Include required parents and accessible titles in Usage.
Keep the listed props specific to the example's current state. The static build checks
the index for duplicate, unlisted, missing or misplaced entries.

### Design principles and ownership

Try [Design principles](https://pds.palmagent.dev/?path=/story/pds-foundations--principles).
Change a preference, edit a session name and cancel a draft.

- **Hierarchy.** Lead with the name. Use quieter text for the current value.
  Add a second line when it explains a consequence or distinguishes similar items.
- **Density.** Group related rows with a single heading. Make room for labels to wrap
  before shrinking the target. Use compact spacing for navigation and comfortable rows for preferences.
- **Actions.** Use a switch for an immediate change and a chevron for a destination.
  Keep one clear primary action in an editor. Put progress or failure next to its owner.
- **Overlays.** Keep simple changes inline. Anchor a menu to a short choice, open a sheet
  for a draft and use a page for deeper navigation. Confirm destructive actions and discarded edits.
  Return focus to the control that opened the surface.

| Owner | Responsibilities | Example |
| --- | --- | --- |
| PDS Core | Tokens, primitives, [controls](src/shared/ui), [patterns](src/shared/ui/patterns) and shared interaction hooks | A search field handles focus, clearing and composition. A floating dock adds elevation and reserves space. |
| Product UI | [Product components](src/design-system/product), [screens](src/design-system/screens) and feature views | Settings chooses searchable terms and group order. The host supplies navigation, theme and session reset. |
| Feature logic | Data, permissions, persistence and recovery | The accounts screen checks write access and commits a change. |

Keep dependencies pointing from Product UI to Core. A standalone control can render without
starting the router, reading a stored preference or opening a data subscription. Storybook
groups examples by the decision they illustrate, so the Settings screen exercises the same
[product composition](src/design-system/product/SettingsIndex.tsx) as the app.

Keep a single use near its caller. Extract a shared component when the behavior must
change together across uses. A wrapper earns its place by owning layout, accessibility
or interaction. Prefer a small local composition when an option would name a single feature.

### Using PDS in the app

[Overview](https://pds.palmagent.dev/?path=/story/pds-foundations--overview)
links each design decision to working examples.

1. Set the type base, ratio, spacing unit, corner multiplier, timing and
   touch minimum in [the foundation configuration](src/shared/ui/tokens/scales.ts).
   The [Tailwind plugin](src/shared/ui/tokens/scale-plugin.ts) emits the
   generated scales during both builds. Lengths use rem.
2. Map scale steps to [layout tokens](src/shared/ui/tokens/layout.css).
   The [role map](src/shared/ui/tokens/foundations.ts) supplies complete
   utilities to primitives and components. Pass local overrides last to `cn()`.
3. Compose product patterns from those components. Keep product data and actions
   in the calling screen. Use `BackButton` for a return action and give it a destination label.
   A floating `NavigationHeader` supplies the glass surface to its controls.
   Menus, sheets, the navigation drawer and desktop sidebar use plain buttons
   on their own surfaces. Keep the full touch target in either context.
   Floating controls become opaque with stronger contrast or reduced transparency.
4. Group related single-line tasks in `TaskTitleGroup` so similar titles keep their endings.
   Use `useComposerMenu` for quick settings while editing. Keep full forms and permission
   descriptions available for deliberate changes.

The default type scale starts at 14px, advances by a factor of 1.2 for headings
and rounds line heights to 2px steps. Use `list` for 15px compact titles,
`reading` for 16px settings labels and `note` for 12px supporting copy with 18px leading.
Editable fields use that larger size on touch devices. Try the ratio slider in
[Typography](https://pds.palmagent.dev/?path=/story/pds-foundations--typography)
to compare your own text at different scales.

[Radius](https://pds.palmagent.dev/?path=/story/pds-foundations--radius)
has four finite steps (4, 8, 12 and 28px) and a pill shape. Use
`nested-surface` on a group and `radius.nested` on its inset children.
The group owns both padding and the outer radius. Override `--pds-inset` or
`--pds-outer` on that group so the inner radius follows automatically.
The default menu has a 12px curve, 4px padding and an 8px inner curve.

| Decision | Roles | Example |
| --- | --- | --- |
| [Typography](https://pds.palmagent.dev/?path=/story/pds-foundations--typography) | `typeStyle` | Use `heading` for a dialog title and `body` for reading text. |
| Spacing and radius | `spacing`, `radius` | Use `spacing.row` between an icon and label, `radius.control` on a field. |
| Icons and targets | `iconSize`, `controlSize` | Pair a row glyph with a separate touch target. Use `target` for controls that grow with their label. |
| [Density](https://pds.palmagent.dev/?path=/story/pds-foundations--density) | `density` prop | Set it once on the parent to change the item gap, inset, padding, icon and minimum height. |
| [Motion](https://pds.palmagent.dev/?path=/story/pds-foundations--motion) | `motion` | Pair `feedback` with a color transition, `slide` with movement, `reveal` with a menu animation and `panel` with large drawer movements. Durations follow reduced motion preferences. |
| Elevation | `elevation` | Use `raised` for a floating control, `overlay` for a menu and `panel` for a dialog. |
| Interaction | `controlState`, `indicator` | Keep keyboard focus visible on selected controls. Use inset focus inside a clipping parent. |

Add a role with its use case in the corresponding Foundation story. Inspect
the rendered sample at enlarged text sizes and in both themes.

Compose [layout primitives](https://pds.palmagent.dev/?path=/story/pds-primitives--layout)
from `src/shared/ui/primitives`. Try each role and inspect the example code
in Storybook.

- Give `Text` a reading role. Use `asChild` to preserve headings, times and other
  semantics. Set `weight` separately for emphasis, `tabular` for counters, and
  `lines` only where nearby context makes a shortened label clear.
- `Text` and `Icon` share semantic tones. Icons are decorative by default.
  Give a meaningful standalone icon an `aria-label` or `aria-labelledby`.
  Name an icon-only button on the button.
- Use `Stack` for vertical groups, with `horizontalAt` for a wider viewport.
  Use `Inline` for horizontal groups and enable `wrap` when space is limited.
  Both support `gap`, `align`, `justify`, `density` and `asChild`.
- `Surface` pairs the background with its foreground. Choose padding, border,
  corner radius and elevation independently. Use `Divider` between groups.
  The horizontal `content` inset aligns with the label after an item icon.
- `Item` arranges a label, description, status, value and leading or trailing
  content. Limit the label and description independently in compact lists.
  Keep actions on their host controls and independent buttons as siblings.
  The [Space example](https://pds.palmagent.dev/?path=/story/pds-product--space)
  uses the same row as the app.

### Building a view

Choose a [shared pattern](src/shared/ui/patterns) before adding page-specific layout.

- Use `Page` to constrain the width and `PageBody` for a scrolling detail pane.
  A transcript or refreshable list already owns its viewport. Keep editable
  settings panes mounted with `hidden` so Back restores the draft and position.
- Use [SettingsIndex](https://pds.palmagent.dev/?path=/story/pds-patterns--settings)
  for grouped preferences. Include the visible name and useful search terms
  in each row key. The overview balances complete groups across two columns when space
  permits. Search keeps controls mounted, hides empty groups and puts matches in one
  reading column. Use `SettingsGroup` and `SettingsCard divided` for detail rows.
  See the [Settings overview](../../docs/USER-GUIDE.md#find-a-setting) for device and installation preferences.
- Keep selection, filtering and drafts with the screen. Use
  [ListDetail](https://pds.palmagent.dev/?path=/story/pds-patterns--list-detail)
  with the workspace sidebar or pass `split` for an inline pair. Pass its Back
  props to the detail header. The active editor stays mounted on resize.
  For routed screens and settings, `useListDetailNavigation` connects each
  entry to its detail and restores focus on return.
- [NavigationPanel](https://pds.palmagent.dev/?path=/story/pds-patterns--navigation-panel)
  places a `DetailList` in the secondary sidebar. Collapsing it keeps the rail.
  Scope `scrollKey` to the destination and query. Use `activeId` to reveal the
  selection unless search results take precedence. Keep the header and footer
  outside the scrolling rows. Each [NavigationEntry](https://pds.palmagent.dev/?path=/story/pds-patterns--navigation-entry)
  marks the current destination. Arrow keys move focus and Enter opens the row.
- Render `ViewState` beside stable content. The owner supplies the snapshot,
  filtered rows, request state and safe recovery action. Keep the list, editor,
  focus and scroll position intact when a refresh fails.
- Keep `FloatingSearch` mounted when the viewport changes. Use a transparent
  dock with the measured height at the edge of the scroll content.
- Place dialog and sheet actions in their footer after the scrolling body.
  Use a toast for brief confirmation, a status for pending work and an inline
  alert for a failure the user needs to resolve.

### Selection patterns

- [OptionItem](https://pds.palmagent.dev/?path=/story/pds-patterns--option-item)
  pairs a label with an optional icon, qualifier and availability state.
  Use a check for a chosen value. Keep independent actions beside the option.
- [OptionList](https://pds.palmagent.dev/?path=/story/pds-patterns--option-list)
  presents a single choice. Arrow keys move focus past disabled items.
  Home and End reach the first and last enabled options. Enter or Space selects.
  For slash suggestions, keep focus and composition in the editor, point
  `aria-activedescendant` at the highlighted option and pass its ID as `activeId`.
- [Picker](https://pds.palmagent.dev/?path=/story/pds-patterns--picker)
  uses a bottom sheet below 768px and a centered dialog at 768px and wider.
  Selecting a value closes the picker. Dismissing it preserves the prior choice.
  Keep a simple field on `Select` when it needs no extra controls.
- [SearchPicker](https://pds.palmagent.dev/?path=/story/pds-patterns--search-picker)
  accepts the caller’s query and matching logic. Set `loaded` after the first
  successful read, even when there are no rows. Keep it set while filtering or
  refreshing. Use `hasRows` for the visible matches and keep existing rows on
  a failed refresh. Distinguish a search with no matches from an empty source. Use the footer for a separate confirmation before connecting a folder.
- [FilterPanel](https://pds.palmagent.dev/?path=/story/pds-patterns--filter-panel)
  shares active filters with `FilterChips`. Derive the count, visible labels
  and reset actions from the same entries. Apply changes as fields change and
  return focus to the trigger when the panel closes or a chip is cleared.

### Search and recovery

Use [SearchResults](https://pds.palmagent.dev/?path=/story/pds-patterns--search-results)
beside a locally searchable list. Give `searchCollection` all rows in the current
scope and a matching function. It normalizes the query for matching and retains
the original text for a wider search. Group, sort or page the returned rows
after matching. A result in another Space must never count as a hidden match.

| What the reader sees | Action | What stays in place |
| --- | --- | --- |
| A collection with no entries | Show the collection’s empty state | Current scope |
| Filters hide every match | Clear filters and focus the filter button | Query and scope |
| No title or other searchable field matches | Clear search and focus the input | Filters and scope |
| A compact list with a wider search available | Offer the wider search for a nonblank query | Original query text |

The pattern uses `ViewState` for loading, errors and retry. Provide a single
`FilterSet` to the panel and the search function. Each entry adds a predicate
to its label and reset action. The pattern renders chips and the result count,
so a screen only needs to render its rows. Keep remote search and partial
responses with their data owner. A partial page cannot establish a hidden count.

In [Collection](https://pds.palmagent.dev/?path=/story/pds-screens--collection),
`useTaskSearch` supplies status and Worktree rules to `TaskFilters` and the results.
Try “design/Workspace” to find just one of the two Spaces named Workspace.
Tasks, Spaces and navigation match the displayed Space name and its folder path.
In [Navigation](https://pds.palmagent.dev/?path=/story/pds-patterns--sidebar),
try searching for “Archived report” and expanding to all tasks. The app owns
the destination, draft and separate search history for that list.

### Loading, errors and recovery

Use [ViewState](https://pds.palmagent.dev/?path=/story/pds-patterns--view-state)
for reads and [ActionFeedback](https://pds.palmagent.dev/?path=/story/pds-patterns--action-feedback)
for writes. Keep network requests, reconciliation and retry safety with the feature.

| State | What stays on screen |
| --- | --- |
| Initial load | Keep navigation and search usable. Render placeholders with a single accessible loading status. |
| Empty | Offer the first action after a successful empty response. |
| No results | Keep the filter visible and offer to clear it. |
| Ready | Show content without a persistent status. |
| Refreshing | Keep the last snapshot, including an empty result. A pull gesture already provides feedback. |
| Initial error | Name the failed read. Offer a safe retry inside its page, panel or picker. |
| Refresh error | Keep usable rows and show one local retry. Keep it visible and disabled throughout recovery. |

- Use [Loading](https://pds.palmagent.dev/?path=/story/pds-components--loading)
  to choose a skeleton, spinner or measured progress. A pending button blocks
  activation immediately, keeps its original label and width, and reveals a
  spinner after 150 ms. The passive refresh mark can stay visible for 300 ms.
  Progress changes use 160 ms. Respect reduced motion and display the result
  or failure as soon as it arrives.
- Keep validation on the field. Preserve drafts and place a failed save beside
  the action. Give a failure one owner, including when a sidebar collapses or
  an overlay opens. Use a read to reconcile uncertain writes before offering
  another action. Never repeat an unconfirmed creation automatically.
- Use the semantic feedback colors for skeletons, tracks, measured progress
  and the error icon. Keep the explanation readable in the normal text color.

### Task conversation feedback

- In [Conversation](https://pds.palmagent.dev/?path=/story/pds-screens--conversation),
  reserve the skeleton for an empty first read. If older messages fail to load,
  keep the current messages and draft in place. Retry just the failed read.
- A pending send has one progress indicator. Once an
  [Activity](https://pds.palmagent.dev/?path=/story/pds-product--activity) starts,
  show progress on the collapsed group or on the running step when expanded.
  Keep the full command in the step.
- Put [delivery feedback](https://pds.palmagent.dev/?path=/story/pds-product--message-queue)
  under the affected message. Offer a status check first when delivery is uncertain.
  If sending restores a draft, keep the failure in the
  [conversation dock](https://pds.palmagent.dev/?path=/story/pds-product--conversation-dock)
  until the user edits, dismisses or resends it, or a receipt arrives.
  Use a toast for an outcome that no longer has a visible owner.
- [Connection feedback](https://pds.palmagent.dev/?path=/story/pds-patterns--connection-feedback)
  uses the header while offline or reconnecting. An active update or a local
  wait for history takes precedence. Clear the notice on recovery.

### Overlay patterns

- [OverlayHeader](https://pds.palmagent.dev/?path=/story/pds-patterns--overlay-header)
  keeps the native title between optional Back and trailing actions. Use
  `SheetTitle` with `leading` and `actions` for navigation. Keep Close with the other
  controls. On narrow screens, the title can use a second row. Give custom viewers a single
  named close action and leave room for long filenames.
- [Feedback](https://pds.palmagent.dev/?path=/story/pds-patterns--feedback)
  announces progress and success politely. Keep failures visible with a
  retry action when recovery is safe. Disable retry while busy, retain
  usable results and clear only the error that the request resolved.
- [OverlayMotion](https://pds.palmagent.dev/?path=/story/pds-patterns--overlay-motion)
  uses the reveal duration for centered surfaces and menus, and the panel
  duration for sliding sheets. Backdrops follow their surface. Let the
  primitive handle entry, exit and reduced motion. Pages and nested menu
  steps use a brief fade that leaves pointer targets in place. A menu opens
  from its anchor and dismisses more quickly than it enters.

- [Responsive sheets](https://pds.palmagent.dev/?path=/story/pds-patterns--overlay)
  use one Drawer implementation. A bottom sheet becomes a centered dialog at 768px.
  Keep one instance mounted during resize to retain the draft, selection,
  focus and scroll position. Navigation and records panels stay on their
  chosen edge. Use `size="panel"` for search so the field stays put when
  the result count changes. Only the results scroll. Full-page settings and
  content viewers keep their own layouts.
- [ConfirmDialog](https://pds.palmagent.dev/?path=/story/pds-patterns--confirm-dialog)
  puts the consequences before the actions and focuses the safe choice first.
  Name the target of a destructive action. For tasks, use `sessionLabel` with
  `sessionQualifiers` so a duplicate title retains its distinguishing Space
  or other detail outside the list. Check `canArchiveTask` at both the menu
  and confirmation, including when Pinky suggests a merged task.
  Use destructive styling for actions that remove data or access. To verify
  asynchronously, prevent the default close, keep the dialog controlled and
  show failures inside it. Block dismissal while verification is pending.
- [EditForm](https://pds.palmagent.dev/?path=/story/pds-patterns--edit-form)
  uses field IDs to focus the first invalid control on submission. `EditField`
  links its correction to the input. Leave server errors and the draft with the
  feature so a retry submits the current values. [FormActions](https://pds.palmagent.dev/?path=/story/pds-patterns--form-actions)
  reads the form’s busy and disabled state. Use `inline` beside a single input.
- [DiscardChanges](https://pds.palmagent.dev/?path=/story/pds-patterns--discard-changes)
  protects edits that would be lost on dismissal. Use `EditSheet` for renaming
  sessions or terminals and editing coding accounts. Cancel, Back, Escape and
  outside taps share a close request. Keep editing returns to the input.
  Close without prompting when values are unchanged or a draft is retained,
  as in routine creation and Space settings.
- [FormOverlay](https://pds.palmagent.dev/?path=/story/pds-patterns--form-overlay)
  keeps the title and actions visible while fields scroll. It handles Enter
  during text composition and keeps errors beside the fields. Use a submit
  action for staged edits and a single Done button for immediate preferences.
  The app measures the visible viewport once for keyboard clearance.
- [FocusReturn](https://pds.palmagent.dev/?path=/story/pds-patterns--focus-return)
  uses the native trigger when possible. When opening from a temporary menu,
  pass the persistent button ref or a function that resolves the current
  target at dismissal. A transition to another overlay can take over focus.
  If the user returns to an editor as a menu or popover closes, leave
  focus in the editor. Back and Escape should dismiss the innermost layer first.

Check the supported flows at 767px and 768px with an editor already open.
Also verify short viewports, larger text, keyboard and touch dismissal,
nested confirmations, a failed submit and retry.

### Screen layouts

Choose a layout from [screens](src/design-system/screens). Views own the route, data,
drafts and actions. The layout owns placement, reading width and scroll boundaries.

- **Workspace** uses bottom navigation below 768px. From 768px the domain rail
  stays visible when the secondary list closes. Keep the active view mounted
  and put its selector in the navigation panel. Tasks opens a new composer on desktop.
- **CollectionScreen** keeps one search input and one scrolling list for Tasks and Spaces.
  Search moves from bottom to top at the workspace breakpoint. Give each filter
  a stable scroll key. Place grouping beside filters in the header so it stays
  reachable during search and never covers a row. For grouped results, use
  `CollectionGroup` inside a grouped screen. Each heading stays within its own
  section and can collapse independently. Use `taskSections` in both
  [Collection](https://pds.palmagent.dev/?path=/story/pds-screens--collection)
  and the task list to keep manual pin order, response priority and grouping aligned.
- **DetailScreen** keeps the header visible while the form or report scrolls.
  Routines and Agents use the same 36rem reading width as settings details.
  With a visible list in the sidebar, open the last selected routine or the
  first available one with its history. Keep **All routines** available.
  On a phone, start with the list and expand history on demand.
- **ConversationScreen** fits two panes when at least 48rem remains after navigation.
  Side chat takes 38% of that space, bounded between 24rem and 30rem.
  Narrower windows show the open chat or terminal alone. Keep the main view
  mounted to preserve the draft. ConversationBody shares measured header and
  dock insets with the transcript. Set `starting` for an empty conversation
  to keep the welcome heading and editor together on a tall desktop. Clear it
  with the first optimistic message. Place Pinky worker questions in the thread
  so the composer remains available.

Use the [layout tokens](src/shared/ui/tokens/layout.css) for reading widths
and rail sizes. Check a narrow phone with enlarged text, the desktop breakpoint
and a desktop window with the secondary list both open and closed.

#### Scrolling and editing

Lists and forms use the measured toolbar edge for visibility, touch and keyboard
focus. On desktop this includes the search field. A short fade softens the edge
of a flat list or form. A grouped list keeps the heading opaque. Conversation
text fades at the measured edge of the header and beneath the floating dock.
The gaps between the header controls do not expose transcript actions.

In Collection, New task and Conversation, **Keyboard open** simulates the visible
area above a software keyboard. The bottom composer and mobile search field
reserve one standard inset below the focus outline. This space is part of the
measured dock, so the last message or result stays reachable. With a physical
keyboard, focusing an input preserves the usual navigation and safe area.

- In [Collection](https://pds.palmagent.dev/?path=/story/pds-screens--collection),
  switch between Tasks and Spaces, scroll past a row, then tap the space between
  header controls. The previous row must stay hidden and inactive. Check the
  scrollbar and use **Refresh error** to try recovery with existing results.
- In [New task](https://pds.palmagent.dev/?path=/story/pds-screens--new-task),
  enable **Keyboard open**, fill the sample draft and attach the sample image.
  Check the destination and account, then change the model while editing.
  The editor keeps its selection. The caret, scrollbar and Send button stay
  separate. The short preview models the available height above a keyboard.
- In [Conversation](https://pds.palmagent.dev/?path=/story/pds-screens--conversation),
  compare **Table and code** with **한국어**. Review the same conversation
  at default text size on a 390–412px phone and a desktop with side chat open.
  Check both themes. Test 320px with 125% text separately for accessibility.
  Turn on **Keyboard open**, add an attachment, and type a long reply.
  Compare **Queue**, **Question and queue**, and **Low limit**. Check that
  the latest lines, queued actions, and warning remain reachable.
  Identifiers stay intact inside tables. A wide table scrolls horizontally
  while a vertical swipe still reads the thread. Wrap a code block and copy it
  to check that the original line breaks survive. Switch panes with a draft
  in each editor and check both selections.
- In [Conversation dock](https://pds.palmagent.dev/?path=/story/pds-product--conversation-dock),
  turn on **Question** and **Multiple messages**. Review the queue while
  typing. A crowded dock scrolls from its bottom edge so earlier notices
  remain reachable above the editor.

### Product components

Use the [product components](src/design-system/product) in both screens and
interactive examples. Keep network requests, drafts and mutations in the caller.

- Use `TaskRow` for task lists and `SessionEntry` for navigation. Keep the
  open action, related links and menu independently focusable. In session
  navigation, show the menu on touch, hover or focus. Keep movement commands
  in the same menu for manually ordered pins. Confirm the named task before
  archiving and preserve the current conversation when editing another row.
  Check `canArchiveTask` in the list, navigation and conversation so the action
  stays unavailable while a shared session reconnects.
  Use the same status labels in groups, filters and rows. Interrupted work
  appears under Stopped. Reserve Done for completed work. Omit a repeated
  badge under a status heading or an active status filter. Keep the status in
  the accessible description and omit the count for a single status result.
  Keep distinct titles on one line. When titles begin alike, allow a second
  line or preserve the suffix of very long titles. For identical titles, add
  only the detail needed to tell them apart, such as Space or agent. Compact rows
  keep the Space beside the task title. Below 18rem of available width, the Space moves below
  the title so both labels are easier to read. Allow two lines for
  the current session and search results. Show their Space when there is
  no other distinguishing detail. When all search matches belong to one
  Space, name it once above the results. Keep the conversation title visible
  when the desktop list is collapsed.
- In [Workspace](https://pds.palmagent.dev/?path=/story/pds-screens--workspace),
  use the desktop session list to search and switch between drafts. Arrow
  keys move focus. Home and End reach the first and last loaded entries
  while a row has focus. Enter opens the focused session. The active session
  keeps its selection when focus moves. The rail stays available when the list closes.
- Use `ComposerField` and `useComposerLayout` for task, new task, Pinky and
  side chat input. Keep the textarea mounted as controls and line count change
  to preserve focus, selection and ongoing IME composition.
- Use `ComposerMenu` for touch choices in a focused draft. Anchor the menu
  to its control, keep the textarea focused throughout selection and constrain
  the options to the visible viewport. Keyboard activation keeps the full
  picker and its normal focus order. Try this in
  [New task](https://pds.palmagent.dev/?path=/story/pds-screens--new-task).
- Let `ConversationDock` order feedback, questions, queued messages, context
  and the editor. A reply replaces the queue until dismissed or sent.
  When a task waits for an answer, replace the disabled composer with
  [the question](https://pds.palmagent.dev/?path=/story/pds-screens--conversation).
  Keep the answer field and actions outside the scrolling options. Preserve
  the draft and attachments, and keep an editable queue available.
  During an upload or retry, use one transfer control beside the usage summary.
  Keep its stop action reachable even when the queue is folded. Show the
  pending message only once, and keep previously queued messages available.
  In panes shorter than 32rem or while a question is open, multiple queued
  messages start folded. Respect the user's choice to expand them.
  When a draft has an attachment, keep the preview removable and leave
  room for the previous reply. A new task can use more space for writing.
  Keep approvals with the relevant transcript item. Measure the transparent
  floating dock for scroll clearance. Keep blocking interactions in page flow.
- Use `Message` for author layout, attachments and actions. `ReplyMarkdown`
  supplies the shared reading layout for headings, lists, quotations, tables
  and code. The product's `Markdown` adds navigation and interactive file,
  diagram and image previews. Resolve media in the caller. Pass resolved URLs to
  `Attachment`. Give draft files a name and size, and offer an explicit
  download action once the file is stored. Keep image previews compact in
  drafts so the user can still read the conversation while composing.
- Use `QuestionCard` for a task that must wait for an answer. In Pinky,
  place `InlineQuestion`, `InlineOptions` and `DecisionActions` with the original
  message. Key drafts and pending actions by request. A worker waiting for
  input leaves the composer, other workers and their answers available.
  Show the selected answer or the scope of a completed approval in place.
  Keep the original draft and each reply separate. `PinkyReplyPreview` keeps
  the editor focused while the user presses Cancel, so the button stays put.
- Keep approval scope and the full request accessible before a decision.
  Preserve the selected response in the conversation. Use `Activity` for
  expandable summaries, steps and execution records. Fetch details on demand.
- Keep waiting turns in `MessageQueue`. Render `MessageDelivery` beside the
  affected message for failed or uncertain delivery. Only offer recovery
  when the caller can safely check or retry the original request.
  In [Conversation](https://pds.palmagent.dev/?path=/story/pds-screens--conversation)
  and [ConversationDock](https://pds.palmagent.dev/?path=/story/pds-product--conversation-dock),
  edit a copy with `QueueEditHeader`. Save in place or cancel, then restore
  the ordinary draft. The task owns edit leases and delivery.
- Pass context usage, account limits and the current time to `ContextIndicator`.
  Show the remaining context at rest. In a short pane, the expanded editor
  has a usage button in the toolbar. Keep warnings, stale readings and
  compaction progress visible. Open usage details for the account and limits.
  The task owns refresh and compaction. Return focus to the trigger before
  opening the compaction flow.
- Use `SpaceRow` with a unique path qualifier for duplicate names.
  In rows and pickers, omit the folder name when it repeats the Space name.
  Keep the shortest unique path in compact labels.
  Use `RoutineSchedule` for editing. Pass history to `RoutineRow` and keep
  requests in the screen. Show the last run until the first visible history
  entry provides the same timestamp.

### Controls and forms

Start with [control states](https://pds.palmagent.dev/?path=/story/pds-components--states)
and the [form example](https://pds.palmagent.dev/?path=/story/pds-patterns--form).
Keep shared focus, validation, disabled and field styles in [the shared control styles](src/shared/ui/controls.ts).
Views choose a role and supply layout constraints such as width.

- Use `Button` for text actions and `IconButton` with an accessible name for
  icon actions. Choose `shape="control"` in forms and toolbars, or `shape="pill"`
  for rounded actions. Use a size prop to change the target.
- Wrap one `Input` or `Textarea` in `FormField`. Put the label, optional id,
  disabled state, description, error and optional sibling action on the field.
  Put native editing props and the ref on the control. An error replaces the
  hint and is announced when it appears. Use `variant="settings"` on the field
  inside a settings card and `variant="reply"` on a growing reply textarea.
- Use [SearchField](src/shared/ui/search-field.tsx) inline in a picker or settings.
  Its label supplies the default placeholder. `FloatingSearch` and `ComposerSurface` use
  `floatingField` for rounded controls raised above the content.
  When controls float over a list, use `useFloatingDock` on a sibling of the
  scroll area. Reserve the measured height at the scroll boundary and keep
  the gaps transparent so the conversation or list remains visible.
- Use a regular `SelectTrigger` in forms and `variant="toolbar"` in a toolbar.
  Use `SettingsSelectRow` for preferences. It keeps the label separate from
  the current value and makes the row clickable even when the value wraps.
  In menus and Select, a check marks the choice, a fill follows the pointer
  and an inset outline identifies keyboard focus.
- Use `SettingsSwitchRow` for a labeled preference. Its `description` and
  `error` props link the switch to supporting text. Use the standalone
  `Switch` beside an independent action, with its own accessible name.

Fixed desktop actions use 28, 32 and 36px heights. Choose a density for
variable-height rows on their parent list or surface. Compact and default
rows start at 32px on desktop and 44px on touch devices. Compact rows use
smaller icons, gaps and padding to leave more room for session titles.
Comfortable settings rows start at 48px. Padding, wrapped text and
descriptions can increase the height. Try duplicate titles and keyboard search in the
[session sidebar](https://pds.palmagent.dev/?path=/story/pds-patterns--sidebar).

Shadow depth describes a surface. Stacking follows the layer tokens.
Menus, dialogs and drawers share a portal layer so a picker inside an open
dialog can appear above it. Toasts and tooltips have higher layers.
Try the nested picker in [Elevation](https://pds.palmagent.dev/?path=/story/pds-foundations--elevation).

Shared controls live in `src/shared/ui`. Product screens supply content
and behavior through patterns such as `NavigationEntry` and `SettingsSwitchRow`.
Pass the description to the row so the pattern can lay out both lines.
Keep labels on the reading style across [Settings](https://pds.palmagent.dev/?path=/story/pds-patterns--settings)
actions, selects and switches. Let long values wrap and rows grow with text size.

[Control states](https://pds.palmagent.dev/?path=/story/pds-components--states)
demonstrates navigation, selection, line wrapping and action hierarchy.
Reserve a filled primary button for the main action in a group. Show the current
destination with the selected fill and a heavier label or icon. In a sliding
control, the thumb shows the current choice. Avoid adding a stripe or
underline to an already highlighted option. Keep the keyboard focus outline
visible independently of selection.

## Brand palette

`src/brand.json` owns the Palm Teal palette for light and dark mode. It supplies
`primary` / `primary-foreground` for filled actions, `primary-active` for pressed
actions and `accent` / `accent-foreground` for selection. The teal scale uses these
values as fixed anchors. When changing them, check the neighboring steps in
`palette.ts` and the hover and pressed states in both themes. Each theme's
`chrome` supplies its `--pds-fill-canvas`. Vite injects the `--brand-*` variables before
first paint. The page's `theme-color` follows the
selected theme. The PWA manifest uses `dark.chrome` for both `theme_color` and
`background_color`: Android can retain these installed-shell colors for the
navigation bar and launch screen instead of following runtime theme changes.
This avoids a white fallback in dark mode; the installed system bar and launch
screen can remain dark in light mode. Keep neutral surfaces and status colors
independent.

Existing Android installations need a WebAPK manifest update before the new
fallback takes effect; reloading the page or updating its service worker alone
does not guarantee that update. See [Chrome's manifest update guidance](https://web.dev/articles/manifest-updates).
Review the generated manifest, live page metadata, contrast, and installed assets
when changing the palette. System-bar rendering needs a physical-device check because
browser, Android, and edge-to-edge behavior can override the requested color.

After editing the palette or `src/assets/palm.svg`, run
`pnpm --filter @palmagent/web icons:generate` to refresh the favicon, adaptive
logo, and PNG app icons. Review both themes, run `pnpm web:verify`, and update
intentional screenshot changes. Components use semantic utilities such as
`bg-primary`, `text-primary`, and the Button `selected` variant; do not embed
brand hex values or color-family utility classes in components.

## Icons

`public/icon-*.png`, `apple-touch-icon.png`, and `favicon.svg` are reviewed
Palmagent source assets. Keep the maskable icon's glyph inside the adaptive-icon
safe zone.

`public/notification-badge.png` is the separate 96×96 notification status-bar
asset: white logo strokes on a transparent background. Android masks its alpha
channel, so never use a filled app icon as the notification `badge`. The notification
body continues to use the color app icon. Both assets are precached by the service worker.

After changing the logo geometry and regenerating app icons, regenerate the badge from its foreground
geometry with `node apps/web/scripts/generate-notification-badge.mjs` from the repository
root (requires the Playwright Chromium installation above). Review the image and run
`pnpm web:verify`. The notification test checks that the built asset is nonempty, monochrome,
transparent, and available offline, along with real service-worker push options; Android status-bar rendering still
needs a device check with a new notification after the updated worker activates.

## Message controls

The conversation's task menu groups Pin and Rename, session tools, and lifecycle
actions separately. [Compact context](../../docs/MESSAGES.md#context-compaction)
summarizes earlier context in eligible Claude and Codex sessions. A first-use explanation
appears before starting. The input area shows progress and offers Retry on failure;
successful compaction leaves a small record in the conversation. Drafts, attachments,
and the reader's scroll position remain in place, and drafts stay editable while
compaction runs. Stop retains the session. Local-shell sessions, active responses,
and unresolved queued messages show an unavailable reason in the menu.

The composer switches immediately to Stop after submitting a prompt, including
new tasks. A Stop click during submission waits for that request to settle before
interrupting the turn and leaving the task resumable. When a blocking question
takes the place of the composer, Stop moves beside the question progress.
During approval, Stop remains in the composer. Typing a follow-up exposes
Send and Queue alongside Stop.
Once the live task confirms the stop, a brief “Response stopped” toast acknowledges
the action. Expected interruption and process-exit diagnostics do not create a run
error notice; unrelated errors remain visible and raw execution records are retained.

The composer stays compact until focused or holding a draft. Text and image
previews expand above the action row, with long drafts scrolling inside the input.
Model and effort open Configure for idle Send and queued messages; an active Send
uses the running turn's settings. Camera and Photos use the existing image limits.

Tap Send to request delivery to the current run where supported, or start a run when idle.
Hold Send to open the Send/Queue toggle. Selecting a mode does not submit; tap
again to send. Queue applies to the current draft and resets after submission.
Send shows the message immediately in the conversation. An inline Working label
appears once at the conversation end while sending or waiting for the agent to
produce output. It hides during reply output and while waiting for your answer
or approval. New tool or reasoning activity can show it again; usage updates,
late message metadata, and pauses between text chunks cannot. Activity summaries
remain available separately from this waiting state. Queue lists only waiting turns.
**Steer instead** (or **Send now** when idle) moves a queued message into the
conversation immediately and restores its queue position if the action fails.
Unconfirmed or rejected delivery keeps recovery controls beside the affected message.
Holding a queued message opens the same [queue actions](../../docs/MESSAGES.md#queue-and-editing)
as its **…** menu. Editing uses the composer while preserving the ordinary text
and attachment draft.

Long press opens controls after 450 ms. Scrolling a containing panel or cancelling
the pointer cancels the hold. A streaming transcript can scroll independently.
Right-click and Arrow Down expose the same actions. Supported
browsers vibrate briefly when a menu opens or the delivery mode changes;
visual feedback remains available when vibration is unavailable.

See [message delivery and recovery](../../docs/MESSAGES.md) for server behavior.

## Transient feedback

Toasts are neutral, text-sized pills centered above the composer or bottom actions.
A new message replaces the previous one. Brief confirmations disappear after
2.5 seconds, errors after 6 seconds, and the exit hint retains its 2-second window.
Longer messages wrap within the viewport. Swipe down to dismiss, or focus the
notification with Alt+T and press Escape. Toasts follow the available keyboard space
and respect reduced-motion preferences.
