import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "../modules/installation/adapters/outbound/config.js";
import { parseFlags } from "./cli-flags.js";

const args = process.argv.slice(2);
let installed;
try {
  installed = loadConfig({ dataDir: parseFlags(args).get("data-dir"), requireInstalled: true });
} catch { /* Before setup, the bootstrap CLI handles the command locally. */ }

const bundled = dirname(fileURLToPath(import.meta.url));
if (installed?.executionNode && installed.pkgDir && installed.pkgDir !== bundled) {
  const child = spawnSync(installed.executionNode, [join(installed.pkgDir, "cli.js"), ...args], { stdio: "inherit" });
  if (child.error) console.error(child.error.message);
  process.exitCode = child.status ?? 1;
} else {
  await import(join(bundled, "cli.js"));
}
