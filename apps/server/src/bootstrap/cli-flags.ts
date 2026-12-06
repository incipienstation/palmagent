import type { Flags } from "../modules/installation/adapters/inbound/cli.js";

// Parse `--flag`, `--flag=value`, and `--flag value` after the subcommand.
export function parseFlags(argv: string[]): Flags {
  const bools = new Set([
    "dry-run",
    "non-interactive",
    "force",
    "purge",
    "pull",
    "plan",
    "automatic",
  ]);
  const vals: Record<string, string> = {};
  const multiple: Record<string, string[]> = {};
  const set = new Set<string>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-y") {
      set.add("non-interactive");
      continue;
    }
    if (!a.startsWith("--")) continue;
    const eq = a.indexOf("=");
    if (eq >= 0) {
      vals[a.slice(2, eq)] = a.slice(eq + 1);
      (multiple[a.slice(2, eq)] ??= []).push(a.slice(eq + 1));
      continue;
    }
    const key = a.slice(2);
    if (["channel", "to", "plugin-version", "plugin-manifest", "expected-version", "distribution", "plan-file"].includes(key) &&
        (i + 1 === argv.length || argv[i + 1].startsWith("-"))) {
      throw new Error(`--${key} requires a value`);
    }
    if (bools.has(key)) set.add(key);
    else if (i + 1 < argv.length && !argv[i + 1].startsWith("--")) {
      vals[key] = argv[++i];
      (multiple[key] ??= []).push(vals[key]);
    }
    else set.add(key);
  }
  return {
    dryRun: set.has("dry-run"),
    nonInteractive: set.has("non-interactive"),
    force: set.has("force"),
    purge: set.has("purge"),
    pull: set.has("pull"),
    plan: set.has("plan"),
    automatic: set.has("automatic"),
    get: (k) => vals[k],
    getAll: (k) => multiple[k] ?? [],
  };
}
