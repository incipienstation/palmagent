---
name: deliver-image
description: Preview a generated image, screenshot, or self-contained HTML file from the current provider session in a Palmagent conversation. Use attachment delivery when an image needs to survive source cleanup.
---

# Preview a file in the current task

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

```bash
palmagent session attach-image --file "<generated-image-path>"
```

Use the same session identity and working directory as for the preview. Leave the command
output visible to the task and include the printed Markdown image link in the final response.
Use that link when a filename is reused for revised images. The first delivered
version also resolves through its original absolute or sandbox-prefixed path.

The task must already exist in this installation. If delivery fails, report the error
or link an available session preview.
