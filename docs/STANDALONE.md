# Standalone installation and migration

Palmagent's standalone distribution includes the application, exact Node runtime, native
addons, daemon and execution hosts. The operator plugin performs installation and updates.
The bootstrap script prepares a CLI only; it never installs services or changes ingress.

| Requirement | Supported |
| --- | --- |
| OS and architecture | Linux x64 or arm64 |
| libc | glibc 2.35 or later, with libstdc++6 |
| Bootstrap tools | curl, GNU tar/coreutils, jq, OpenSSL 3, awk, grep, sed, diff |
| Application services | systemd 254+, user manager, lingering, delegated cgroup v2 |
| Task execution | Git and at least one authenticated provider CLI (Claude Code, Codex, or Antigravity) |

For Antigravity, sign in with `agy` as the installation owner. The installation check can
detect the CLI and its version. Sign-in is checked when a task opens a session. See
[agent setup and usage](USER-GUIDE.md#agents-and-usage).

macOS, Windows, musl and 32-bit hosts are rejected. Platform archives are built on Ubuntu
22.04 and tested in a baseline container with no network, system Node, or npm. That test
covers runtime loading; service acceptance needs a host with the service prerequisites.

The HTTPS bootstrap entry point is `https://palmagent.dev/install.sh`, which redirects to
the installer hosted at `https://releases.palmagent.dev/install.sh`. Downloads must follow
HTTPS redirects (for example, with `curl --fail --location --proto '=https' --proto-redir '=https'`). It discovers the
saved channel, defaults a fresh installation to Stable, verifies signed metadata and
archive SHA-256, and retains the bundle under the user's Palmagent CLI directory. An
explicit `--prefix` isolates a temporary CLI and leaves the user's command link alone.
Preview requires an explicit choice. There is no fallback when a channel is unavailable.

## Updates

The shared `config.json` owns the channel. Installation metadata independently records
`npm` or `standalone`. Existing Stable npm installations stay on npm unless a migration is
requested. Selecting Preview on npm causes the next update to plan a standalone migration.
Changing the preference alone does not activate software. Standalone stays standalone when
switching channels. Version downgrades remain refused.

Plan schema v2 includes current/target distribution and `action` (`keep`, `update`, or
`migrate`), plus the signed manifest and archive hashes for standalone. Apply uses that
private plan file and revalidates it. Durable UI update requests retain the same selection;
a channel move cannot silently substitute another release. `--dry-run` stays offline.

The new contract starts at 0.2.x. A 0.1.x CLI cannot operate with a 0.2.x plugin, or vice
versa. The update plugin prepares an exact compatible standalone CLI in an isolated prefix,
verifies the participating new plugin manifests, and runs that release directly for migration.
The shell command selects the active installation for its data directory. In bundles with
`bin/palmagent-release`, the executable printed by bootstrap selects the downloaded release. Keep the existing data directory, account and service scope.
Automatic updates defer this compatibility-line transition for operator handling.

Candidates are verified before maintenance, then retained under the installation's releases
directory. Their bundled Node binary is copied by checksum into the retained runtimes directory,
which both existing and new daemons accept; the host's Node is not substituted. Activation uses
the existing maintenance lock, compatibility checks and health
verification. Compatible Linux daemon updates accept durable Task submissions during owner replacement
as described in [Task runtime](TASK_RUNTIME.md#full-application-updates). Independent executions keep their original release and Node paths. Legacy
installations must become idle before migration. Failed activation attempts restore the
previous application when possible and otherwise retain a recovery receipt. Neither a
failed update nor rollback restores a database. Old npm packages and retained artifacts are
not automatically deleted.

## Release trust

Channel and release documents are Ed25519-signed envelopes. Verification uses their exact
decoded payload bytes, followed by schema and identity checks. Official immutable GitHub
Release assets carry the per-platform archives. A signed channel journal records publication
with non-fast-forward overwrite protection; GitHub Pages activates the complete channel site
after the release assets have been verified. The initial trust root is the HTTPS bootstrap and its embedded
public keys. Publish a client trusting the replacement key before switching signing keys.
An empty trust store intentionally prevents any release from being installed or published.

## Migration from Settings

Settings → Updates shows the current installation type. For npm installations,
**Move to standalone** resolves a signed release on the selected channel and requests
the migration without changing the channel or automatic-update preference. The existing
updater checks plugin compatibility, pins the artifact, and preserves data and settings.
Legacy installations wait for active tasks to finish. Pending or failed updates must be
resolved before requesting a migration. There is no reverse conversion to npm in Settings.
