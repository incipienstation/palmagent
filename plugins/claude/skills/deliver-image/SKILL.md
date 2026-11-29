---
name: deliver-image
description: Preview a generated image, screenshot, or self-contained HTML file from the current provider session in a Palmagent conversation. Use attachment delivery when an image needs to survive source cleanup.
---

# Preview a file in the current task

Generate conversation-only previews directly in the current session output directory. Create
the directory if needed and use a distinct filename for each revision.

- Codex uses `${CODEX_HOME:-$HOME/.codex}/generated_images/$CODEX_THREAD_ID/`.
- Claude Code uses `<project-directory>/<session-id>/tool-results/`. Use the project directory
  containing the current session's JSONL transcript under `${CLAUDE_CONFIG_DIR:-$HOME/.claude}/projects/`
  and the current `${CLAUDE_SESSION_ID}`.

Link raster images with Markdown image syntax and an absolute path. For a self-contained HTML
preview, emit the following marker as a standalone paragraph, substituting the absolute path
as a JSON string. Verify the preview while the source is available.

```text
visualize{"path":"/absolute/path/to/preview.html"}
```

## Keep an image with the task

For an image that needs to survive source cleanup, or an image available only in a temporary
directory outside the session output directory, submit it from the producing session on the
Palmagent host. Use the installed CLI from the [CLI bootstrap guidance](../.shared/bootstrap.md).
Check that `palmagent session --help` lists `attach-image` when using an older installation.

```bash
palmagent session attach-image --agent codex --file "<generated-image-path>"
```

For Claude Code use `--agent claude --session-id "${CLAUDE_SESSION_ID}"`. Codex
reads `CODEX_THREAD_ID`. Run from the task's original working directory or pass
`--cwd` with that directory. Preserve the session's provider home. Leave the command output visible to the task and
include the printed Markdown image link in the final response.
Use that link when a filename is reused for revised images. The first delivered
version also resolves through its original absolute or sandbox-prefixed path.

The task must already exist in this installation. If delivery fails, report the error
or link an available session preview.
