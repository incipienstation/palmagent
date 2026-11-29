# Using a CLI that predates session auto-detection

For dispatch and image attachment, supply the current provider and exact session:
`--agent codex --session-id "$CODEX_THREAD_ID"` or
`--agent claude --session-id "${CLAUDE_SESSION_ID}"`. Run from the original working directory
or pass it with `--cwd`. Check that `session --help` lists `attach-image` before using it.

For a file preview, create the current session's output directory if needed:

- Codex uses `${CODEX_HOME:-$HOME/.codex}/generated_images/$CODEX_THREAD_ID/`.
- Claude Code uses `<project-directory>/${CLAUDE_SESSION_ID}/tool-results/`. Use the project
  containing the exact session's transcript under `${CLAUDE_CONFIG_DIR:-$HOME/.claude}/projects/`.

For dispatch on a CLI whose session help lacks `PALMAGENT_TERMINAL_ID`, check that variable
in a managed Claude shell first. Match its exact ID to a running entry in `palmagent terminal list`
for the bound installation. Direct the user to that terminal's title and Task or Space. If no
running entry matches, continue with native session dispatch.
