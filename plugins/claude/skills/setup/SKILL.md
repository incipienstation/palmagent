---
name: setup
description: Reconfigure an existing Palmagent installation, adopt its host ingress, or change its domain, port, concurrency or repository roots. Use install for a new instance and doctor for diagnosis.
---

# Reconfigure Palmagent

Read [CLI bootstrap](../.shared/bootstrap.md) and [host ingress](../.shared/ingress.md).
The CLI manages the application; this plugin manages the host connection. Existing proxy
files and certificates survive CLI updates and must be inspected before adoption or edits.

Inspect saved configuration and the connection contract. Apply requested changes only;
retain the release channel, custom data directory and unspecified values. `--data-dir`
selects an installation; it does not move persistent data. Use `install` if none exists.

For a domain or port change, prepare and record both the application and ingress changes
before activation. Keep the old route until the new one is verified. A new domain changes
the passkey RP ID and the GitHub callback URL. Verify each enabled method on the new origin. Optional settings use existing
values or CLI defaults, not extra configuration questions.

Preview application changes:

```bash
<cli> setup --dry-run --non-interactive <changed-config-flags>
```

Review the planned files, configuration differences, bootstrap changes and activation
effects before applying. Native setup preserves saved provider, proxy, CA and locale
environment settings even when the invoking shell differs. Older CLIs may show only a
generic preview and rebuild these values from their caller: privately reproduce the saved
allowlisted environment, including absent values, and compare effective configuration after
setup. Do not print credentials or infer preservation from an unchanged `install.env` alone.

For authorized work, initialize preferences with `<cli> config init` using the same data
directory, then apply:

```bash
<cli> setup --non-interactive <changed-config-flags>
<cli> connection --data-dir <installed-data-dir>
```

Setup may migrate an existing package to the native daemon during an idle window;
this verifies lingering and user-service delegation, registers its user bootstrap, and
removes obsolete system services after health verification using one-time sudo.
Existing native system services migrate through this same idle setup path. The CLI enforces activity checks for service activation. Preserve active work and do not
manually restart services to bypass a refusal. Configure/adopt ingress through its actual
owner, following the shared reference's ownership, validation and recovery procedure.
If only application settings changed, an unchanged route requires no rewrite or reload.

For an explicitly requested native direct-read cutover, use a release supporting the listener.
Persist `NATIVE_READ_HTTP_PORT` in `install.env`, choosing a free loopback port distinct from
`PORT`, then preview/apply setup. Setup and updates retain this setting; legacy supervisors
reject it. The flag alone does not change ingress. For a reads-only cutover, use the five GET rules from the release's routing
map, retaining the existing origin and ingress controls.
After cutover run `<cli> connection diagnose`: when configured, it also requires authenticated
Rust responses and the expected version for every selected route. For rollback, return the
routes to the normal gateway on `PORT` first, then remove the setting and apply setup.

For a routine-definition cutover, use the matching release's listener and routing instructions.
Probe the loopback listener with an authenticated, same-origin malformed create request and check
for HTTP 400 and the Rust response marker. Apply the two routine method/path rules and repeat
the probe through ingress. Manual run and stop stay on the normal gateway. Both routes
reach the same retained scheduler on current releases. To roll back just the writes, remove
the two routine rules and reload ingress. Connection diagnosis covers the five reads.

Verify runtime and public HTTPS separately. For login method changes, recovery or a changed
domain follow [login methods](../.shared/login-methods.md). Preserve unrelated login methods.
Report any retained old routes or recovery work.
