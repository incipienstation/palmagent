---
name: deliver-image
description: Return a self-contained HTML preview or attach a temporary image before cleanup.
---

# Return an HTML preview or a temporary image

Chat displays completed Codex image results and previews local image links in replies. For a workspace
screenshot, link the file directly, for example `[Screenshot](screenshots/result.png)`. Palmagent
keeps a task copy when the preview first loads.

## Preview self-contained HTML

From the original Task working directory, use the installed CLI's session output directory:

```bash
palmagent session output-dir --ensure
```

Generate the preview directly in the printed absolute directory. Use a distinct filename for each
revision. Pass `--cwd` with the original directory if the shell has moved. Preserve the provider
home. If the CLI needs the current identity, pass `--agent` and the exact native session ID.
In Claude Code use `--agent claude --session-id "${CLAUDE_SESSION_ID}"` when the skill supplies
the ID but the tool shell does not export it.

For older CLIs, check `palmagent session --help`. If it lacks `output-dir`, use the
[older session CLI instructions](../.shared/legacy-session-cli.md). If a supported command
reports an identity or directory error, resolve it before writing.

For a self-contained HTML preview, emit the following marker as a standalone paragraph, substituting the absolute path
as a JSON string. Verify the preview while the source is available.

```text
visualize{"path":"/absolute/path/to/preview.html"}
```

## Keep an image with the task

For an image that will be removed before its first preview, or one outside the workspace
and session output directory, submit it from the producing session on the
Palmagent host. Use the installed CLI from the [CLI bootstrap guidance](../.shared/bootstrap.md).

```bash
palmagent session attach-image --file "<generated-image-path>"
```

Use the same session identity and working directory as for the preview. Leave the command
output visible to the task and include the printed Markdown image link in the final response.
Use that link when a filename is reused for revised images. The first delivered
version also resolves through its original absolute or sandbox-prefixed path.

The task must already exist in this installation. If delivery fails, report the error
or link an available session preview.
