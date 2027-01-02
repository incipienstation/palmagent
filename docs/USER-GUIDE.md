# Using Palmagent

This guide covers the web app and operator plugin after installation. For plugin setup
and the host access boundary, start with the [README](../README.md).

## Choose a release channel

Use the Palmagent plugin in Claude Code or Codex. The plugin handles its internal
CLI installation and commands; users do not need to install or run the CLI directly.

**Stable** is the default for a new user. Ask Palmagent to install the service or
show your settings, and it uses your saved preference on subsequent requests.

<details>
<summary>Try Preview</summary>

Tell the Palmagent plugin: **“Use Preview for Palmagent.”** It saves the preference
and keeps it for future updates. Preview is available to everyone and includes alpha,
beta, and release-candidate versions. Saving this choice does not deploy a release;
ask Palmagent to update when ready. Preview does not grant access to a staging host.

</details>

Both plugins share your saved channel preference. It survives new conversations,
plugin/package updates, and service reinstalls; the plugin manages the setting.

Ask Palmagent to return to Stable to change the saved preference. An update that would
downgrade is refused; returning to an older release requires a separately planned rollback.
A missing Stable release never falls back to Preview.

## Switch sessions on desktop

Choose **Tasks** on the left to open the sidebar alongside your conversation or
draft. Group chats by **Status** or **Space**, then select a chat to resume it.
The sidebar remembers your grouping on this device. Choose **New task** to
start a conversation.

Use **↑** and **↓** to move through a sidebar list and **Enter** to select a row.
In **Tasks**, the compose button sits above the list or in the conversation header
when the sidebar is closed. Collapsing the list keeps the navigation icons visible.
**Pinky** opens directly into your ongoing chat.

Questions and approvals you can answer appear under **Needs you**. A pinned chat
moves there temporarily and returns to its saved position once answered.

In a desktop task or new task, press **←** at the start of the message box with
no text selected to focus the current chat or the first available row. Use **↑**
and **↓** to browse without switching chats. Press **↓** on the last row to
return to the first, or **↑** on the first row to focus search. Press **→** or **Enter** to open
the focused chat and start typing, or **Escape** to return to your draft. If
the list was collapsed, it closes again when you select a chat or cancel.

In a desktop conversation or the new task composer, press **Ctrl+K** (**⌘K** on
Mac) to search active tasks, even with the sidebar closed. Search by title, prompt,
Space, or agent. Chats with the same title show their Space and, when needed,
the agent or last activity time. Press **Enter** to open a result and focus its
message box. **Escape** clears the search and returns focus. A sidebar opened by
the shortcut closes again after a selection or cancellation.

Choose **Search all tasks** to include archived tasks in the same sidebar.
Clear the search to return to your groups. To browse archived tasks on their
own, open **Filters** and choose **Archived**.

## Switch views on a phone

Use the bottom bar to switch between **Tasks**, **Pinky** (when enabled) and
**Spaces**. Return to a tab to pick up where you left off. Tap **Tasks** in a
conversation or **Spaces** inside a Space to return to its list. A dot on
**Tasks** means a task needs your response.

Tap the grid icon or swipe from the left edge to open the navigation drawer.
It shows **Needs you** above pins and recent tasks, including questions and
approvals from older chats. Use **Search sessions** to find an active task.
Clear the search to see **Routines**, **Terminals** and **Agents** again.
**New task** and **Settings** stay at the bottom of the drawer while you search.

## Find a setting

In **Settings**, search by preference or group name. Change **Appearance** directly
under **On this device**. Under **Installation**, **Space settings**, **Repository search
paths** and **Updates** open their own screens. Back returns to the filtered list and
keeps any folder path you were entering.

## Spaces

On a phone, open **Tasks** and choose **Status** or **Space** beside **Filters**.
You can switch groups while typing in search. The bottom navigation hides while the keyboard is open.
Both views show **Pinned** first in your saved pin order. Each task appears once.
Status groups the remaining tasks by state, starting with **Needs input** and
**Needs approval**. Each row shows the task title and Space. Space view groups
the remaining tasks by folder and puts requests you can answer first in each group.
Pinned and Space rows show a badge on the right when a task needs your response.
Open the row menu to view its pull requests.
Switching views keeps your search and filters. The app remembers your last view.

All groups start expanded. Select a heading to collapse or expand its tasks. The app
remembers your choice on this device. Search temporarily expands matching groups.

In the desktop sidebar, **Needs you** and **Pinned** appear above the other groups.
Choose **Space** to group the remaining tasks by folder. Each Space heading stays in
view as you scroll its tasks. Use its folder or plus button to open the Space or start a
task there. Open **Spaces** to search by name or folder. On desktop, the sidebar
lists Spaces beside the tasks of the last Space you selected or the most recently
active Space on your first visit. Choose **All Spaces** for the activity overview
or **Add Space** to connect another folder. With the sidebar closed, choose
**Spaces** on the left to open the full Space list.

In the Spaces sidebar, **Enter** opens the first search result and **Escape**
clears the search. Spaces with the same name show a short folder qualifier.
Full folder paths and **Terminals** are available in each Space's details.

A Space includes all of its Worktree tasks. Use **Filters** inside the Space to
narrow the list to a Worktree or status. Filtering changes the list, not the
execution folder for a new task. Back restores the previous list's search and
reading position.

Pull down on Tasks or Spaces to refresh their data in place. Search, filters, and
the current screen stay available; a failed refresh keeps the existing list.

## Start a chat

Open **New task**, check the **Space** above the composer, and send your first
message. Starting from a Space or a conversation selects its Space. Elsewhere, the
composer uses the last Space you chose. If none is selected, choose one. Use the same picker to add a
Space. Model, effort, permission, and optional Git worktree isolation are in the
composer settings. Choose **Permission → Default** to use the local CLI permission settings
for the selected account and working directory. On an existing task, the selection
applies when you send the next message while idle.

On desktop, select the model name for quick changes or the sliders for the full
settings form. On a touch screen, tap the model, Space or account while typing to
keep your place in the draft. While a quick menu is open, the first tap outside it
or the send shortcut closes the menu without sending. Typing continues the draft.

The account next to the Space receives the first message and every later turn in that task.
Open it to choose Codex, Claude, or Antigravity, then an account. A single available account is
selected for you. With several accounts, choose one or explicitly set a default for that tool
by choosing the Space under **Settings → Space settings**. An unavailable default requires another choice. **Session details**
shows the account used at task creation.

In **Settings → Coding accounts**, give each existing login profile a distinct name. For another
Codex or Claude login, sign in with the native CLI using a separate profile directory on the
dispatcher host, then add that directory in Settings. Use `CODEX_HOME` for Codex and
`CLAUDE_CONFIG_DIR` for Claude. The local account uses the installation's usual login.
Antigravity uses the host login. Disabling an account removes it from new choices. Existing
tasks continue with their saved directory; keep its login available for those conversations.
Scheduled agent routines continue to use the installation's local account.

Use the microphone to dictate into a draft with any coding agent. Codex transcribes the audio
in a separate session. Review the text and send it when ready. The task keeps its coding account.

In **Settings → On this device → Voice input account**, choose a Codex account to use for all
dictation on this device, including **Shake to dictate**. **Auto** uses the current Codex task's
account. For other agents, it uses the Space's Codex default or the only enabled Codex account
when no default is set. If a choice is needed, select an account before recording starts.
That choice becomes the device preference. You can return to **Auto** in Settings.

Drafts are saved separately for each Space. Changing the target carries your text
and attachments; if that Space has a draft, choose which to keep. Skills stay saved
with their original Space, with a reminder to select Skills for the new target.

Your message appears immediately in the conversation, with **Stop** available while
creation finishes. If creation cannot be confirmed, use **Check status** or **Retry**
beside the message. Retry reconnects to the same creation attempt without starting a
duplicate chat. A rejected message offers **Edit message**, preserving its text and
attachments. Name the conversation afterward through its **⋮** menu.

Use **+ → Files** to attach documents, source files, or other files up to 256 MiB
each. A message can contain up to eight attachments within the shared upload limit.
Use **×** on a file card to remove it from your draft. During a file upload, the
percentage shows how much the browser has sent. **Confirming send…** means the
browser finished uploading and is waiting for a response. If you stop at this
point, check the conversation before retrying. You can download sent files later.
The agent receives local paths to the original files for the turn. File format support
depends on the tools it uses to read them.

The total encoded attachment request must fit within 500 MiB. Base64 encoding
adds roughly one third to the original file size, leaving room for slightly less
than 375 MiB of original attachments per message. Larger batches need separate
messages. Existing reverse proxies must allow request bodies of
at least 524288000 bytes; a lower proxy limit can still reject an upload.

Use **+ → Videos** to attach an MP4, WebM, or MOV video up to 20 MiB. The browser
must be able to decode it. The original stays available for playback, and the agent
receives up to eight timestamped frames for visual analysis. Audio is not sent.

### Read a conversation

Conversations open with the latest messages and Trace activity summaries. Scroll
up to read older pages; your reading position stays in place as they arrive.
Expand **Activity** to see its steps, then open a step to read progress commentary
or inspect a tool's input, output and any failure. **Load more steps** loads another
page. New events and completion preserve your disclosure choices. An active Trace
replaces the separate **Working…** indicator.

The provider's first explicit label determines where a message appears. Unlabeled
text stays in the conversation. If the provider later marks it as progress, it
moves into Activity. Partial and final answers stay in the conversation. The same
rule applies when older display records are rebuilt on upgrade. The original
execution records remain intact.

Very large messages and images offer a separate load button for their full content.

Select a file link to open the viewer. Saved PDFs support page navigation and zoom.
For other documents and archives, check the name, type and size before choosing
**Download file**. The viewer previews UTF-8 text up to 1 MiB. Source references
such as `src/app.ts:42` and `src/app.ts#L42` highlight the line in the current workspace.
If the source changes, reopen the link to review it again. Closing the viewer returns
focus to the link.

The chat uses one display style. Older Compact/Verbose preferences no longer change
it. Use **Task actions → Execution records** to inspect recorded events, including
lifecycle metadata that does not appear in the conversation. Records load in pages,
with large record bodies loaded in chunks. Closing the panel keeps your draft and
conversation position.

### Finding earlier messages

In longer conversations, choose **Jump to message** in the header. Search the loaded
messages and select a question or reply. Use **Load earlier messages** to search farther
back. **Scroll to bottom** returns to the latest output.

When you switch tasks from the session list, each conversation keeps its reading position
while its history is cached. Unsent messages and side questions stay separate in this tab.

Use **Expand code** or **Expand table** to read a reply in a larger view. Close the view
to return to the message. When a message contains several photos, open one and use
**Previous image** or **Next image** to browse the others.

### Side questions in Codex

Choose **Task actions → Side chat**, or send `/btw your question`, to ask a
question using a separate copy of the current conversation. The main task keeps
running. Side chat opens beside the conversation on desktop and fills the view
on mobile. It uses a read-only workspace and does not continue the main task's goal.

**Back to main chat** hides the panel while keeping its conversation and draft.
Use **Resume side chat** in Task actions to return; a **New reply** indicator
appears when a response finishes while the panel is hidden. **Stop side response**
only stops the side response.

Use **Side chat actions → End side chat** to end the temporary conversation.
Side chats also end when the server restarts, their task closes, or they are left
unattended for 30 minutes. If a connection is lost, the open view retains its
received messages and offers a new side chat. Side chats are not saved in the
main conversation or the task list. They require a Codex version supporting
ephemeral thread forks.

## Space base branches

When registering a Git Space, leave **Base branch** blank to detect the remote's
current default branch. Palmagent prefers `origin`, or the sole remote if it has
another name. If that lookup is unavailable, it uses the cached remote default,
then the current checkout. Detection uses locally available commits; it does not
fetch branches. An explicit value overrides detection.

Open a Git Space and choose **Space details (…) → Space settings** to edit its
base branch and default accounts. You can also select the Space from **Settings → Space settings**.
Enter a locally available branch or Git ref, such as `develop` or
`origin/develop`. The saved choice is preserved across restarts and registration.
Changes apply to future isolated tasks and routine runs. Existing tasks and the
original checkout stay unchanged. Regular chats without isolation run in the
original directory; plain folders have no base branch.

## Removing a Space

Open the Space, choose **Space details (…) → Remove Space**, and confirm.
Removal deletes its archived task history and routines and keeps the connected
folder on disk. Archive its tasks, close its terminals, and stop any running
scripts before removing it.

## Routines

Ask the Palmagent plugin, for example, “Run the report script every weekday at 9”
or “Create a daily Codex review for this space.” The `routine` skill creates the
same routines shown in the app. It also supports inspecting history, changing
schedules, pausing, deleting, and explicitly running a routine now.

Choose **Agent task** for reasoning or **Script** for code execution without an AI call.
Scripts run through `/bin/sh` as the server account. Git spaces use a fresh worktree
from the configured base ref; commit referenced scripts first, because untracked files
and installed dependencies are not copied. Plain folders run in place. Worktrees and
generated files are retained; their locations appear in execution history. Removing a
routine removes its history but leaves those files on disk.

Scripts have a configurable timeout (default five minutes, maximum one hour), capture
up to 64 KiB of combined output, and record their exit status. Each routine can have
one running script; the installation runs up to four scripts at once. Busy scheduled runs
are recorded as skipped. Use **Stop script** in the app or ask the plugin to stop a run.
On native daemon installations, running scripts survive web restarts and application updates.
The independent application service also keeps script scheduling and result recording active
while the web is down. Source and legacy local runners stop scripts with the server;
updates wait for those scripts to finish. Scripts are not automatically rerun, and missed
schedules during scheduler downtime do not catch up. See the
[runtime lifecycle](DAEMON.md#updates-and-migration) for backend and migration details.

For agent routines, open the linked Task in run history to check the outcome or stop it.
On current daemon installations, a restart skips missed schedules but resumes delivery
of [already accepted Task requests](RUST-MIGRATION.md#agent-routines) with their original IDs.

All schedules use the server timezone; the plugin checks it when interpreting natural-language times.

## Plugin skills

In a Codex or Claude Code chat, type `/` or tap the skill button to
[select a skill](SKILLS.md) for a message. Look for the Palmagent logo in the
picker. Ask the plugin to manage routines, settings, session handoff, updates or
installation without running its CLI yourself.

## Pinky (experimental)

Turn on **Settings → Experimental → Pinky** to start your chat, memory and background
reviews across devices. Pinky uses your selected chat account’s quota. A browser that
previously had Pinky on carries that choice over the first time it connects after the update.
Turning Pinky off stops saving and recalling notes, stops background reviews and clears
their follow-up checks. It preserves your notes, chat, reminders and work already underway.

Open **Pinky** in navigation.
Tell Pinky “영어로 답해줘” or “Please reply in Korean” to set your usual reply language across
conversations, devices, and coding accounts. “Write just this answer in English” or a request
to translate a document applies to that output. Say “Forget my language preference” to return
to following the conversation. Pinky’s controls follow your device’s language.

Pinky opens your main chat and can send the first message. Reply to discuss a
waiting decision, review a project whose pull requests have merged, or revisit quiet work.
On mobile, use the bottom navigation to leave the main chat. In an earlier conversation,
the Back arrow returns to the previous page or to your main chat on a direct link
with no previous page.
Pinky can answer a status question directly or take on work and tell you what it will do.
When Pinky promises a follow-up, you can leave the chat. Its result appears in the
chat, and devices with notifications enabled receive an alert. On installations with independent
executions, a compatible application update keeps the running agent and its pending follow-up.
Results from delegated work quote the request so you can keep talking about other topics.
Open **View original report** on the reply or expand the finished job in **Activity**
to read the saved result, including background omitted from chat. Reply to the message
to revisit a particular report. An unconfirmed result can include information Pinky
could verify. Check the remaining work before deciding whether to repeat it.
Older jobs may have only a preview and their original chat reply.

Activity shows the last five worker command deliveries separately from the work result.
A host receipt means the command was queued. Adapter confirmation covers the provider
operation supported by that adapter, which can be a local write. It does not guarantee
that the agent read or acted on your input. Definite rejections can retry up to twice.
If delivery is uncertain, check the session before sending another instruction.

For session details or tool activity, open **Pinky → Activity → Diagnostics**.
While the chat is idle, Pinky can flag a decision or suggest a next step when
there’s a reason to act. A quiet week alone doesn’t warrant a message. Pinky
can stay quiet or check again later. Follow-up checks survive a server restart
and run even with the browser closed. Select a task title in a suggestion to
open that task.

**Pinky Brain** handles new chat messages, including in existing conversations. It uses
the coding account and model by default. Open **⋯ → Agent & account → Account →
Chat account** to choose a separate local CLI login. Your selection applies
to chat on this device and sets the account for background reviews across devices.
With Antigravity as the coding agent, select a
local Codex or Claude login for Brain. Existing local login choices carry over. A previous
**Off** setting becomes **Same as coding**. There is no need to restart the conversation.

Brain receives your message and up to 12 recent messages from this chat, with up to
1,600 characters from each. It can look up earlier messages, Space names and task titles,
save reminders and remember your reply language. It sees the names of attachments and selected skills.
When it delegates, the chat’s coding agent receives the original inputs and works with
the account and permissions in effect when you sent the request. Switching accounts
affects future requests. A message sent during a chat turn waits for that turn to finish.
Once Pinky delegates the work, you can keep chatting while the agent runs.

Open **⋯ → Memory** in the main chat to inspect or forget individual notes.
Memory follows the Pinky switch. If you previously paused memory, saving and
recall resume automatically with Pinky enabled after the update.
Pinky can save preferences, decisions, project facts and commitments from your own
messages. Tell Pinky when a decision changes or ask it to forget one. The selected
Brain receives up to 48 short notes across Spaces, devices and accounts. It matches
them by meaning. A saved note never approves work or schedules a reminder.
Forgetting a note leaves the original messages and execution records intact.
Your usual reply language stays separate.

Pinky reviews changed activity or a follow-up it scheduled, at most once an hour.
It waits for five quiet minutes after chat activity. The review can use recent chat,
up to 20 project tasks across Spaces, pull request and check status, and up to eight
completed work summaries. Pinky also checks the last eight suggestions for related
work to avoid repeating itself. It can use saved notes and remember a short quote from
a completed result. Reviews cannot run commands, browse the web, change projects
or grant approval.

While Pinky works, the dots in chat can show an icon for the current action, such as
searching, reading files or checking GitHub. The indicator clears when work finishes
or waits for your answer. If several jobs run together, the chat shows one indicator.

Select the chat title to open **Activity**. Review active work and recent results,
send guidance to a running agent, or stop a job. In **⋯ → Agent & account → Permissions**,
turn on **Ask before starting new work** to review each new
assignment before the agent starts. Changing this setting leaves pending requests
intact. The coding account’s permissions still apply.

Pinky can offer choices in chat to clarify the scope before starting work. A coding
agent can also ask for input as it works. Tap a single choice to send it
immediately, or choose **Write a reply** to answer in your own words. For multiple
selections or a group of questions, choose your answers and select **Send answers**.
Pinky marks confirmed choices in the original message. Your regular chat draft stays
separate.

Review the assignment or requested action in the message before deciding. **View full
request** shows the details supplied by the agent. Only the approval buttons grant
permission. You can also find pending requests in **Activity** after a compatible update.
Agents configured to decline actions automatically may report a blocker directly.

Pinky keeps the full conversation. Brain uses temporary Codex or Claude sessions.
Delegated Codex work also uses a temporary thread. New turns stay out of the saved
Codex session list. Older sessions already saved by Codex remain there. Continue in
Pinky to keep this history. Quote an earlier reply or reattach a file if Pinky needs it again.

Ask for research in any message or reply to a suggestion with your question.
When all pull requests for an eligible task have merged, open the suggestion’s
**⋯** menu and choose **Archive task…**. Check the task name before confirming.

Messages go to the chat by default. To quote a message on a touchscreen, swipe
its bubble to the right and release when the arrow lights up. Slide back before
releasing to cancel. You can also press and hold the bubble or choose **⋯**
beside it, then select **Reply**. Check the quote above the input.
Sending the reply or selecting **×** returns you to your chat draft. If sending fails,
the reply and its draft stay together for another attempt.

Select a quote or the reply count under a message to read the exchange. Opening
this history leaves your draft and reply target unchanged.

Open **⋯ → Agent & account → Model** to change the model or reasoning effort.
To switch coding accounts during a conversation, open **⋯ → Agent & account → Account**,
select a provider and account, then choose **Switch for this chat**. The next turn
starts a fresh provider session with recent chat text. Your messages and reminders
stay in place. Finish or stop any active turn and resolve pending messages before
switching.

To revisit a topic, ask Pinky about it or open **⋯ → Search messages**. A word or phrase
finds up to 20 recent matches across Pinky, including earlier conversations. Choose **Reply**
for a match in this chat or **Open original** for a match in another conversation. Existing
links and notifications still work. If an older request needs an answer, select
**Pinky → Activity → Answer earlier request**. Brain can ask a clarifying question if
several requests fit. Pinky works across registered Spaces and can answer general questions
with zero Spaces registered.

Tell Pinky what to remind you about and when. For example, ask “Remind me to review the draft on Sunday.”
If Pinky asks for a time, reply “At noon.” Pinky saves the reminder and confirms the time in the chat.
Dates and clock times use the requesting device’s time zone. Explicit commands such as
`/remind 30m Review the draft` or `/리마인드 내일 09:00 초안 확인` go directly to the scheduler.
To revisit a message, open its **⋯** menu and choose **Remind me**. While replying,
you can also select the bell above the input.
Pick a time there or enter a date and time. Each message can have its own reminder.

**⋯ → Reminders** lists the upcoming reminders for this conversation. Select one to change
its time or clear it. **Add chat reminder** schedules a follow-up for the whole conversation.
When due, Pinky posts in the chat, with the original message quoted for a message reminder.
A device with an active push subscription at scheduling time also receives an alert that
opens the conversation. Delivery continues while the app is closed and resumes when the
server comes back online.

## Pin chats

Choose **Pin** from a chat's **⋮** menu in the task list or conversation.
**Pinned** appears above the [task groups](#spaces) and above **Recent tasks**
in the phone drawer. Search and Space filters still apply.
In the sidebar and phone drawer, a chat awaiting your response
moves to **Needs you** until you answer.

Drag a pinned chat to a new position in navigation, or open its **⋮** menu and
choose **Move up** or **Move down**. These menu actions also work with touch and
the keyboard.

Pins and their order are saved on the server and shared across devices. Their
order stays fixed as new messages arrive. Choose **Unpin** to return a chat to recent-activity
ordering; archiving a chat also removes its pin. Pinning does not start or stop
agent work.

## Space search paths

In **Settings → Repository search paths**, add or remove folders where Palmagent
should find Git repositories. These are folders on the server, shared across
devices. Changes take effect on the next search without a restart.

The installation owner can manage the same setting locally:

```bash
palmagent settings get
palmagent settings get repo-roots --json
palmagent settings add repo-roots /srv/repos /mnt/projects
palmagent settings remove repo-roots /srv/repos
palmagent settings set repo-roots /mnt/projects --dry-run
palmagent settings set repo-roots
palmagent settings reset repo-roots
```

Use `--data-dir <path>` for the server's custom installation directory.
`set` replaces the complete list; with no paths it disables automatic discovery
without removing registered spaces. `reset` restores `REPO_ROOTS` from
`install.env`, or the server environment for a manual installation. An unset
default disables discovery. Saved settings take precedence over those defaults.
For a manually launched server, run the CLI with the same data directory and
`REPO_ROOTS` environment when inspecting or restoring defaults.

All write commands support `--dry-run`, and `--json` returns effective
`repoRoots`, `defaults`, and `source`. Added paths must be readable directories;
use absolute paths or quote `~/...` to expand the current server owner's home.
Changes are stored privately in `<data-dir>/settings.json`. Run the CLI as the
same user as the server. The web controls require sign-in; they do not change
service configuration or require service-management privileges.

Automatic discovery searches up to four directory levels below each root and
skips hidden folders and nested repositories. Manual Space registration can
still use other paths; folder browsing includes the server user's home and the
configured roots.

## Sessions and working directories

The Tasks screen groups sessions by Space. Open a Space and use **Filters → Worktree**
to narrow its tasks to a working directory. Each Space remembers its own filters.

After a Codex or Claude Code task finishes its turn, open **Task actions → Session details**.
Under **Resume in your shell**, choose **Release to shell**. This pauses Palmagent control
and provides a quoted native `codex resume` or `claude --resume`
command with the session ID, directory, provider home, instance binding, and selected model/effort.
Run it on the same host under the service account. The native CLI controls its own
interactive permission prompts. Open only one local writer for a session.

To connect a local session to Palmagent, use the **dispatch** plugin skill or run
`palmagent dispatch` (also available as `palmagent session dispatch`) from the active
agent session in its original working directory. A Codex
session whose app-server exposes a local control socket connects to the same native
session. Keep the local app open: its messages and execution state appear in Palmagent,
and **Send now** reaches the active turn. **Queue** waits for the turn to finish.
Only dispatched sessions are connected. Existing dispatched previews connect automatically
when their original server is available.

If you resumed an idle Task directly in the Codex terminal, run **dispatch** there
to bring later turns into the same Task. Palmagent matches its last reply to a
completed Codex turn before importing the continuation. If dispatch fails, keep
the terminal open and check the error. The existing Task may still show an older
conversation.

Dispatch checks recent history for gaps. Run `palmagent session dispatch --full-sync`
to recheck all available import ranges, including older messages. Recovered events
are appended to the Task log. The importer verifies the saved file prefix and skips
intervals owned by Palmagent. A changed prefix or a missing ownership boundary
requires investigation. Historical questions are records and grant no new permission.

For connected sessions, **Show terminal command** opens another client on that same
server without releasing Palmagent control. Model and permission settings remain managed
by Codex. If the connection drops, Palmagent preserves the conversation and draft and
reconnects. An unconfirmed input is not automatically resent. **Stop** interrupts the
current turn while leaving the native server and other clients running.

Standalone Codex and Claude Code sessions without a shared connection retain saved-message
preview. Follow-up becomes available after their local writer exits and the final transcript
synchronizes. These transfers retain the native session ID and working directory, and require
Linux, a shared local provider home, and a native JSONL transcript. Transcript size
does not limit session synchronization; records are read incrementally.
Preview waits for unfinished records to be saved. Missing, rewritten, or identity-mismatched
transcripts leave the transfer pending with an error. No turn starts automatically when a
connection or transfer completes. Palmagent never copies credentials or rewrites the provider's
transcript. Raw resume commands can still open an independent writer; use the connected
session's terminal command to join its server.

### Conversation previews

Codex environment updates are retained as execution records and hidden from conversation
messages. Completed Codex image generation results appear in the conversation. A reply can also
use an ordinary Markdown link to a PNG, JPEG, GIF, or WebP file.
Palmagent shows the picture inline and opens a larger viewer when selected. When Palmagent receives the reply, it saves a copy of each readable local image
(up to 5 MiB) under the task's attachment retention policy. If the image is unavailable at
that point, opening the preview retries the capture. Older replies can also capture on first view. Later replies can link to a new version at the same path.

Local previews can read the workspace or the task's registered session output directory.
Codex uses `generated_images/<thread-id>/` under its provider home. Claude Code uses
`<session-id>/tool-results/` beside its project transcript. Self-contained HTML previews
read the original file when opened. Both kinds of preview require sign-in.

Select a Markdown link to `sandbox:/mnt/data/report.html` to open
a self-contained HTML export in the isolated viewer. On Linux, a file under
`/mnt/data/` must match the exact sandbox link in the saved assistant reply.
It must be a regular `.html` or `.htm` file owned by the application user, up to
5 MiB, with no symbolic or hard links. Keep the file in place. Each opening reads
its current contents. Ordinary source links still open in the file viewer.

For an inline HTML preview, run `palmagent session output-dir --ensure` in the task's
working directory. Write the HTML file in the printed directory and include its absolute path
as a JSON string in a standalone paragraph in the reply:

```text
visualize{"path":"/absolute/path/to/preview.html"}
```

Palmagent saves linked files from the registered session output directory and, on Linux,
from `/mnt/data/`. For example, a reply can link to `sandbox:/mnt/data/report.pdf`.
The exact file link must appear in the saved assistant message. On Linux the file must
belong to the application user and have no symbolic or additional hard links. Common
workspace documents, spreadsheets, presentations and archives are also saved. Each
copy is subject to the 256 MiB file limit, available attachment storage and retention
settings. When you open an older link or retry a failed capture, Palmagent can save
the file if it still exists. Pinky keeps linked worker files before worker cleanup.

On Linux, Palmagent also captures reply images under `/mnt/data/` when the path
matches a link in the saved assistant reply. Images do not need prior tool inspection
or local provider history. This includes animations and files replaced after inspection.
The file must be a supported image owned by the application user, with no symbolic
or hard links, and remain available until capture succeeds.

Pinky saves images linked in a completed worker result before composing its reply or
releasing the worker. It reads them from the worker's workspace, allowed directories,
registered session output directory or `/mnt/data/` and retains them in the conversation's
attachment store. Reply links to those images remain readable after worker cleanup.

For a temporary image outside the preview directories, the producing session can run
`palmagent session attach-image --file <path>` (up to 4.5 MiB) and use the printed link.

Images inspected by tools stay inside Trace. Expand a step to inspect its images.
PNG, JPEG, WebP, and GIF data are supported (up to 5 MiB each, four images per event).
Unsupported formats remain a text notice. Arbitrary filesystem paths in tool output are not served.

Run `palmagent compatibility` to see supported agent CLI ranges. `palmagent doctor`
reports installed versions outside those ranges.

## Agents and usage

Open **Agents** to see Codex, Claude Code, and Antigravity installed on the Palmagent host. Each
agent has the same sections: installed and latest release versions, account
limits, and activity recorded by Palmagent. Existing Usage bookmarks still work.

Packaged Palmagent runs new Claude task turns through its bundled
[Claude Agent ACP adapter](https://github.com/agentclientprotocol/claude-agent-acp)
using ACP v1. It uses the host's installed `claude` executable, the task's selected
Claude account, and its working directory. The **Default** and **Don't ask** permission modes, manual
context compaction, and legacy runner sockets use the native Claude integration.
Source runs select ACP when `claude-agent-acp` is on the host's `PATH`.

Packaged Palmagent uses its bundled Codex ACP bridge for ordinary Codex task turns.
It starts the installed `codex` in the selected account and workspace. The task's
explicit sandbox modes apply with approval set to `never`. **Default** uses the native
integration to inherit sandbox and approval settings. Shell-connected shared sessions,
Side Chat, manual compaction, slash commands and older workspace-with-network tasks
use the native integration. Source runs use the workspace's pinned
`codex-acp` executable when it is on `PATH`.

To use Antigravity, install the [official CLI](https://antigravity.google/docs/cli/tutorial/)
on the host, run `agy` as the Palmagent installation owner, and sign in. In a new
Task or agent routine, choose **antigravity** in the agent picker. The model picker
lists the variants available through `agy models`. Palmagent uses `agy acp` for
responses, tool activity, permission requests and follow-up turns in the same
conversation. Select **Bypass** under **Permission** to have Antigravity approve all tool
permission requests while this option is selected. To follow up during a response,
choose [Queue](MESSAGES.md#queue-and-editing). Antigravity cannot accept **Send now**
until the response finishes. Use the current packaged execution host or the
in-process development server. Update the CLI on the host with `agy update`.

**Update** runs the native CLI updater after confirmation and verifies the
installed version afterward. It requires Palmagent sign-in and a recognized
native installation. Package-manager and custom installations are updated on the
host with their own installer. Refreshing the screen only reads status. Updates
share the host operation lock with Palmagent updates; the last result survives a
server restart. An interrupted update is reported as unverified and is never
replayed automatically.

The latest published release may differ from the version selected by the CLI's
configured channel. Palmagent flags versions outside its tested adapter range.
CLI updates do not change Palmagent's own release channel or update preferences.

For Codex and Claude Code, account limits show remaining allowance and reset times for the host account,
shared with its other sessions. Task details show the account used by that task
using the same presentation. Reports refresh every five minutes; a passed reset
time or unavailable report does not imply a full allowance. Antigravity limits show **Not reported**.

Palmagent activity covers its recorded tasks, not every native CLI session or an
account bill. All agents use the same metric order. A dash means the CLI did not
report that metric, while an actual reported zero stays zero. Input totals include
cached input; cached input and reasoning output are subsets, not additional usage.

## Updates

Ask **“Check for Palmagent updates”** to see the target version and which plugins
need changing. Ask **“Update Palmagent”** to apply that plan. The CLI, server, web
app, native daemon, and execution hosts ship together. Older compatible operator
plugins update through their native managers, even when the app is already current.

Ask **“Turn on automatic updates”** to install eligible updates discovered when
you open or return to the app. Automatic updates are off by default and follow
your saved Stable/Preview channel. They stay within the current `x.x.x` version
line and refresh installed compatible plugins. On independent-execution installations, running, queued,
or waiting tasks continue through application updates.
A new compatibility line waits for a plugin-assisted update.
With the current compatibility rule, a new Stable patch also needs that flow;
automatic advancement currently applies to prereleases within the same version line.

Ask **“Show my update settings”** to check the preference, pending request, and last result,
or **“Turn off automatic updates”** to stop future attempts. An update already
applying is allowed to finish. Failed installations pause automatic retries until
a successful manual recovery.

In the web app, open **Settings → Updates** to see the running server version,
choose Stable or Preview, toggle automatic updates, and inspect the last check.
The visible app checks for releases when it connects or returns to the foreground.
A tab that detects a different server version skips this check until versions match.
Ordinary visits reuse a successful check for 15 minutes and a failed check for one minute.
**Check again**, changing channels and enabling automatic updates in Settings all
bypass the cache. A channel change alone checks availability without installing.
With automatic updates enabled, an eligible release installs and the screen switches automatically. Plugin updates
also run when the app is current; start a new agent session to load new skills.
Managed installations retain their policy and scope. If a read-only plugin check fails,
automatic updates can retry on the next visit after one minute. A failure while applying
a plugin update pauses retries and reports recovery information. With automatic updates disabled,
**Update** schedules the displayed version. There is no recurring update timer. Existing timers are retired
when the updated package is activated.

During a package update, the browser may briefly reconnect while independent agent
executions continue. Local CLI sessions remain externally owned. See [session lifecycle](SESSION-LIFECYCLE.md)
for execution, migration, and recovery details.

Linux package installations also provide persistent Task and Space shells in the
web app and through `palmagent terminal`. Shells have independent service lifetimes,
restore their screen after reconnecting, and retain their starting worktree until
they finish. See [shell access](terminals.md) for controls and installation requirements.

The first upgrade from a legacy runner installation waits for active work to finish.
Source installations retain their idle guard.

After the server changes version, the app prepares the new screen and switches
at a quiet moment automatically. Drafts, attachments, open forms, and conversation
position are preserved per tab. An in-flight submission or text composition delays
the switch. **Update** also completes without a second refresh click, even with
automatic installation disabled. If saving the screen fails, the existing page
stays open with a retry option. An older tab can still start a Task or send a message when the
message protocol matches. With compatible turn controls it can also stop the expected run or
answer a pending question.
Refresh when the app asks before making other changes. Switching the browser version preserves
the installed package and database.

Channel and update preferences are shared by the CLI and both operator plugins.
Changing them requires a signed-in session and a package installation whose owner
has non-interactive service-management access. Source builds show update status
without offering host update controls.
