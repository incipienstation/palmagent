import { BRANDING } from "@palmagent/shared";

export function cliHelp(version: string): string {
  return `${BRANDING.productName} — ${BRANDING.cliName} v${version}

Usage: ${BRANDING.cliName} <command> [options]

Commands:
  install      Install the application runtime (proxy/TLS managed by the plugin)
  setup        Reconfigure the application runtime and public domain
  view         Inspect or restart PWA serving (status|restart)
  doctor       Diagnose the local application runtime
  connection   Print the connection contract; diagnose checks public HTTPS/auth/SSE
  update       Apply config, or fetch the selected release channel with --pull
  auto-update  Access-triggered updates: enable, disable, status (off by default)
  update-settings  Internal web update bridge (JSON; installation runs separately)
  config       Internal plugin settings API: get, init, set --channel <name>
  routine      Manage scheduled agent tasks and scripts (run routine --help)
  settings     Manage Space search paths (run settings --help)
  terminal     Manage persistent shells (run terminal --help)
  daemon       Inspect or replace the native supervisor (status|hosts|restart)
  dispatch       Alias for session dispatch
  session        Dispatch a session, find its preview directory, or deliver an image
  compatibility  Check the installed CLI against an operator plugin version
  uninstall    Remove application units (proxy/TLS preserved; --purge removes data)
  auth         Manage host-owned sign-in methods (run auth --help)
  passkey      Mint a fresh device-enroll link for an existing install
  start        Run the web server directly (dev/manual; reads env)

Common options:
  --dry-run            Render + print everything, change nothing (install/setup/update/uninstall)
  --non-interactive,-y Never prompt; use flags/defaults
  --domain <d>         Public domain (required for a fresh install)
  --port <n>           Internal loopback port (default 4100)
  --concurrency <n>    Max concurrent turns (default 8)
  --data-dir <path>    Locate install state for every command (default ~/.local/state/${BRANDING.stateDirName})
  --repo-roots <list>  Colon-separated repo scan roots
  --claude-config-dir <path>  Claude CLI config/creds dir (CLAUDE_CONFIG_DIR); blank = ~/.claude
  --force              Proceed past failed preflight (install)
  --pull               update: fetch the selected release channel (package installs only)
  --plan               update: resolve the exact target and plugin actions as JSON; change nothing
  --plan-file <path>    update --pull: apply a standalone plan with its pinned artifact identity
  --distribution <d>   update: npm or standalone; Preview requires standalone
  --plugin-manifest <p> update: installed plugin.json path; repeat for each participating plugin
  --automatic          update --pull: saved opt-in and compatible releases; existing executions continue
  --channel <name>     stable (default for new installs) or preview; remembered for updates
  --to <version>       update --pull: select an exact version; downgrades are rejected
  --plugin-version <v> compatibility: require the same x.x.x, including prereleases
  --purge              uninstall: also delete the data dir (irreversible)

  --version            Print the version
  --help               Print this help
`;
}
