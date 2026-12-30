---
name: dispatch
description: Connect a local Codex shared session to Palmagent, preview a standalone Codex or Claude Code session, or return a session previously handed off to a shell. Use when the user asks to continue this conversation in Palmagent.
---

# Continue this session in Palmagent

Use the installed `palmagent session dispatch` command on the Palmagent host under
its service account. `palmagent dispatch` is a shortcut on versions that list it in
`palmagent --help`. Use the full command for compatibility with older installations.
For a session owned by a Codex app-server with a local control socket,
Palmagent connects to the same execution: the terminal can stay open and both clients
can send input. Standalone Codex and Claude Code sessions use saved-message preview
until their native writer exits. The user's dispatch request authorizes connecting
the identified session. Do not end or kill the current CLI automatically.

1. Read the [shared CLI bootstrap guidance](../.shared/bootstrap.md) for finding the
   matching installed CLI. Check `palmagent compatibility` for standalone execution
   ranges; shared-server capabilities are negotiated by dispatch itself.
   This skill needs an existing instance; do not install, update, or reconfigure one
   merely to make dispatch available.
2. Run dispatch from the original session working directory with its provider home.
   If `session --help` lacks `PALMAGENT_TERMINAL_ID`, first follow the
   [older session CLI instructions](../.shared/legacy-session-cli.md) for managed terminals.

   ```bash
   palmagent session dispatch
   ```

   Current CLIs recognize a managed Claude terminal before requiring its native session ID.
   Pass `--cwd` if the shell has moved. When both providers expose IDs, pass `--agent` for the
   current provider. When the tool shell lacks the current session ID, pass the agent and exact
   ID explicitly (in Claude Code, `--agent claude --session-id "${CLAUDE_SESSION_ID}"`).
   Ask for the native ID if unavailable. Never infer it from the newest transcript or a title.
   For an older CLI whose `session --help` lacks `output-dir`, use the
   [older session CLI instructions](../.shared/legacy-session-cli.md).

   The CLI detects the native parent process through shell wrappers. Use `--wait-pid`
   only when the exact active native CLI PID is known. For a non-default instance,
   pass `--data-dir "<instance-state-directory>"` using its known installation binding.
   Local and service provider homes must match; do not copy credentials to fix a mismatch.
   Normal dispatch rechecks recent history. For older gaps, when the installed
   `session --help` lists `--full-sync`, use `palmagent session dispatch --full-sync`
   to verify and repair all recorded import ranges. Preserve the same identity flags.
3. Check the exit status first. On failure, say **dispatch failed**, include the
   error, and explain that the latest local turns may be missing in Palmagent.
   An existing Task, link, idle status, or Palmagent ownership cannot confirm
   synchronization. Never present any of them as a successful dispatch.
4. If dispatch returns a terminal, report its title, ID and Task or Space. **Type here**
   continues the same Claude run. Otherwise report the returned task ID and connection result. When the command reports
   `Session connected`, follow-up is available in Palmagent without closing the terminal.
   Both clients share the existing session; Send now reaches its active turn.
   Closing either client does not transfer ownership. Do not tell the user to exit a connected CLI.
   When it reports `Session reconnecting`, shared ownership is retained. Report the
   connection error and wait for reconnection; do not ask the user to close the CLI.
   When it reports `Session queued`, explain that only saved-message preview is
   available and preserve any reported connection error. For this fallback only,
   follow-up becomes available after the local writer exits and synchronization succeeds.
   Do not describe a preview as an active connection.

A direct Codex resume can reconnect to an idle Task when Palmagent can verify
the last completed turn. Older servers may reject this as already controlled.
Keep the reported error and diagnose it within the requested scope. Do not edit
native transcripts or Palmagent's database to force a transfer through. Shared
clients must use the same app-server; never resume the thread in a second app-server
to bypass a failed connection. A disconnected shared session retains shared ownership
and reconnects without replaying unconfirmed input.
