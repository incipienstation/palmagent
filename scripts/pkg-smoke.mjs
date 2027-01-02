// Install and boot exactly the tarball packed by this run, with isolated state.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { freePort, smokeEnv, startSmokeServer } from "./lib/pkg-smoke-runtime.mjs";
import { smokeTerminal } from "./lib/pkg-smoke-terminal.mjs";
import { smokeRetainedView } from "./lib/pkg-smoke-view.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PKG = join(ROOT, "build/pkg");
const args = process.argv.slice(2);
assert(args.length === 0 || (args.length === 2 && args[0] === "--pack-destination"),
  "Usage: node scripts/pkg-smoke.mjs [--pack-destination <directory>]");
const scratch = mkdtempSync(join(tmpdir(), "palmagent-smoke-"));
let server;

try {
  for (const dir of ["home", "cache", "tmp", "pack"]) mkdirSync(join(scratch, dir));
  assert(existsSync(join(PKG, "package.json")), "build/pkg missing: run pnpm pkg:build first");
  const pkg = JSON.parse(readFileSync(join(PKG, "package.json"), "utf8"));
  const buildInfo = JSON.parse(readFileSync(join(PKG, "build-info.json"), "utf8"));
  const binName = Object.keys(pkg.bin ?? {})[0];
  assert(binName, "package has no bin");
  const port = await freePort();
  const env = smokeEnv(process.env, scratch, port);
  const options = { cwd: scratch, env, stdio: "inherit" };
  // CI retains the exact tarball installed below; the default remains disposable.
  const packDirectory = args.length ? resolve(ROOT, args[1]) : join(scratch, "pack");
  mkdirSync(packDirectory, { recursive: true });
  assert(!readdirSync(packDirectory).some((name) => name.endsWith(".tgz")),
    "Pack destination already contains a tarball; use a fresh directory");

  console.log("[smoke] packing current artifact");
  const packed = JSON.parse(execFileSync("npm",
    ["pack", "--json", "--pack-destination", packDirectory],
    { cwd: PKG, env, encoding: "utf8" }));
  assert.equal(packed.length, 1, "expected one freshly packed tarball");
  const tarball = join(packDirectory, packed[0].filename);
  const entries = execFileSync("tar", ["-tf", tarball], { env, encoding: "utf8" }).trim().split("\n");
  const has = (suffix) => entries.some((entry) =>
    entry === "package/" + suffix || entry.startsWith("package/" + suffix + "/"));
  for (const file of ["web/index.html", "README.md", "LICENSE"]) assert(has(file), "missing " + file);
  assert(!has("public") && !has("docs/archive"), "unexpected fallback or archive");
  execFileSync("npm", ["init", "-y"], { ...options, stdio: "ignore" });
  execFileSync("npm", ["install", tarball], options);
  const installed = join(scratch, "node_modules", pkg.name);
  for (const entry of ["server", "execution-host", "provider", "terminal-host"]) {
    const bundle = readFileSync(join(installed, entry + ".js"), "utf8");
    assert(bundle.includes(buildInfo.sourceCommit) && !bundle.includes("__PALMAGENT_BUILD__"),
      entry + " must carry the packaged build identity for telemetry");
  }
  const daemonManifest = JSON.parse(readFileSync(join(installed, "daemon/manifest.json"), "utf8"));
  assert.equal(daemonManifest.protocol, 1);
  assert.equal(daemonManifest.applicationRuntime, 1);
  for (const key of ["executionHost", "installationPolicy", "cli"]) assert.equal(daemonManifest[key], 1);
  assert.equal(daemonManifest.sourceCommit, buildInfo.sourceCommit);
  for (const platform of ["linux-x64", "linux-arm64"]) {
    const bytes = readFileSync(join(installed, "daemon", platform, "palmagentd"));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), daemonManifest.artifacts[platform]);
    const application = readFileSync(join(installed, "daemon", platform, "palmagent-runtime"));
    const api = readFileSync(join(installed, "daemon", platform, "palmagent-api"));
    assert.equal(createHash("sha256").update(application).digest("hex"), daemonManifest.applicationArtifacts[platform]);
    assert.equal(createHash("sha256").update(api).digest("hex"), daemonManifest.apiArtifacts[platform]);
  }
  const daemon = join(installed, "daemon", `${process.platform}-${process.arch}`, "palmagentd");
  assert.deepEqual(JSON.parse(execFileSync(daemon, ["version"], { env, encoding: "utf8" })),
    { version: pkg.version, sourceCommit: buildInfo.sourceCommit, protocol: 1 });
  const application = join(installed, "daemon", `${process.platform}-${process.arch}`, "palmagent-runtime");
  assert.deepEqual(JSON.parse(execFileSync(application, ["version"], { env, encoding: "utf8" })),
    { version: pkg.version, sourceCommit: buildInfo.sourceCommit, protocol: 1 });
  const api = join(dirname(application), "palmagent-api");
  const nativeCli = (...args) => execFileSync(api, ["cli", "release", join(scratch, "absent-node"), ...args],
    { env: { ...env, PATH: "" }, encoding: "utf8" });
  assert.equal(nativeCli("--version").trim(), pkg.version);
  assert.match(nativeCli("--help"), /--plan-file/);
  assert.equal(JSON.parse(nativeCli("compatibility")).version, pkg.version);
  assert.match(nativeCli("compatibility", "--plugin-version", pkg.version), /: compatible/);
  assert.deepEqual(JSON.parse(nativeCli("compatibility")), JSON.parse(execFileSync(process.execPath,
    [join(installed, "cli.js"), "compatibility"], { env, encoding: "utf8" })));
  const bin = join(scratch, "node_modules/.bin", binName);
  assert.equal(execFileSync(bin, ["--version"], { env, encoding: "utf8" }).trim(), pkg.version);
  // An old daemon may still supply its recursion guard to an interactive shell.
  const active = join(scratch, "active-cli");
  mkdirSync(active);
  writeFileSync(join(active, "cli.js"), 'console.log("active-release")');
  writeFileSync(join(active, "install.env"), `DOMAIN=fixture.example\nMODE=package\nPKG_DIR=${active}\nEXECUTION_NODE=${process.execPath}\n`);
  const versionArgs = ["--version", "--data-dir", active];
  const cliOptions = { env: { ...env, PALMAGENT_CLI_FORWARDED: "1" }, encoding: "utf8" };
  assert.equal(execFileSync(bin, versionArgs, cliOptions).trim(), "active-release");
  assert.equal(execFileSync(process.execPath, [join(installed, "cli.js"), ...versionArgs], cliOptions).trim(), pkg.version);
  assert.match(execFileSync(bin, ["terminal", "--help"], { env, encoding: "utf8" }), /Ctrl\+\]/);
  await smokeTerminal(join(scratch, "node_modules", pkg.name), scratch, env);

  const agentMetadata = JSON.parse(readFileSync(join(ROOT, "packages/shared/src/agent-compatibility.json"), "utf8"));
  assert.deepEqual(pkg.palmagent.agentCliCompatibility, agentMetadata, "package metadata preserves the declared agent ranges");
  assert.deepEqual(JSON.parse(execFileSync(bin, ["compatibility"], { env, encoding: "utf8" })),
    { version: pkg.version, agents: agentMetadata }, "packed CLI reports the same compatibility metadata");

  const baseVersion = pkg.version.split("-")[0];
  for (const pluginVersion of [baseVersion, `${baseVersion}-alpha.1`, `${baseVersion}-beta.1`, `${baseVersion}-rc.1`]) {
    assert.match(execFileSync(bin, ["compatibility", "--plugin-version", pluginVersion],
      { env, encoding: "utf8" }), /: compatible/);
  }
  const [major, minor, patch] = baseVersion.split(".").map(Number);
  for (const cliArgs of [
    ["compatibility", "--plugin-version", `${major}.${minor}.${patch + 1}`],
    ["compatibility", "--plugin-version", "next"],
    ["compatibility", "--plugin-version"],
    ["update", "--channel"],
    ["doctor", "--channel", "preview"],
    ["update", "--plan=false"],
    ["update", "--plugin-manifest"],
    ["doctor", "--automatic"],
    ["auto-update", "enable", "--unexpected"],
  ]) {
    const result = spawnSync(bin, cliArgs, { env, encoding: "utf8" });
    assert.equal(result.status, 1, `invalid CLI request should fail: ${cliArgs.join(" ")}`);
  }
  assert(!existsSync(join(scratch, "data")), "compatibility and invalid flags must not create installation state");

  const configPath = join(env.HOME, ".palmagent", "config.json");
  const readPreferences = (cwd = scratch) => JSON.parse(execFileSync(bin, ["config", "get"],
    { cwd, env, encoding: "utf8" }));
  assert.deepEqual(readPreferences(), { schemaVersion: 1, channel: "stable" });
  assert(!existsSync(configPath), "reading settings must not create a file");
  execFileSync(bin, ["config", "init"], { env, encoding: "utf8" });
  execFileSync(bin, ["config", "set", "--channel", "preview"], { env, encoding: "utf8" });
  assert.equal(readPreferences(join(scratch, "home")).channel, "preview", "another process and working directory share preferences");
  execFileSync(bin, ["config", "set", "--channel", "stable"], { env, encoding: "utf8" });
  const savedPreferences = readFileSync(configPath, "utf8");
  execFileSync(bin, ["config", "init"], { env, encoding: "utf8" });
  execFileSync(bin, ["config", "set", "--channel", "stable", "--dry-run"], { env, encoding: "utf8" });
  assert.equal(readFileSync(configPath, "utf8"), savedPreferences);
  assert.equal(statSync(configPath).mode & 0o777, 0o600);
  assert(!existsSync(join(scratch, "data")), "settings changes must not initialize service data");

  server = startSmokeServer(bin, scratch, env);
  const origin = `http://localhost:${port}`;
  let healthy = false;
  for (let i = 0; i < 40; i++) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    server.assertRunning();
    // Require the new process's own listener announcement before accepting HTTP.
    if (!server.listening()) continue;
    try {
      const response = await fetch(origin + "/api/health", { signal: AbortSignal.timeout(1000) });
      const health = await response.json();
      if (response.ok && health.ok === true) {
        assert.deepEqual(health.build, buildInfo, "running package build identity differs from its artifact");
        assert.equal(health.updateMaintenance, false, "packed server exposes the maintenance handshake");
        healthy = true; break;
      }
    } catch { /* not ready yet */ }
  }
  assert(healthy, "new server did not become healthy within the deadline");
  const compatibility = await fetch(origin + "/api/compatibility", { signal: AbortSignal.timeout(3000) });
  assert.equal(compatibility.status, 200);
  assert.deepEqual(await compatibility.json(), { agents: agentMetadata });
  const updates = await fetch(origin + "/api/settings/updates", { signal: AbortSignal.timeout(10_000) });
  assert.equal(updates.status, 200);
  assert.deepEqual(await updates.json(), { currentVersion: pkg.version, availability: "not-installed", settings: null });
  const searchPaths = join(scratch, "search folders");
  mkdirSync(join(searchPaths, "project", ".git"), { recursive: true });
  const searchSettings = (...args) => JSON.parse(execFileSync(bin, ["settings", ...args, "--json"], { cwd: scratch, env, encoding: "utf8" }));
  assert.deepEqual(searchSettings("get").repoRoots, []);
  searchSettings("add", "repo-roots", searchPaths, "--dry-run");
  assert(!existsSync(join(scratch, "data/settings.json")), "settings dry run does not write");
  searchSettings("add", "repo-roots", searchPaths);
  const settingsResponse = await fetch(origin + "/api/settings/repos");
  assert.equal(settingsResponse.headers.get("cache-control"), "no-store");
  assert.deepEqual((await settingsResponse.json()).repoRoots, [searchPaths]);
  assert.deepEqual((await (await fetch(origin + "/api/repos/discover")).json()).repos.map((repo) => repo.path), [join(searchPaths, "project")]);
  searchSettings("set", "repo-roots");
  assert.deepEqual((await (await fetch(origin + "/api/repos/discover")).json()).repos, []);
  searchSettings("reset", "repo-roots");
  assert.equal(searchSettings("get").source, "installation");
  server.assertRunning();
  assert.equal(statSync(join(scratch, "data/session-control.sock")).mode & 0o777, 0o600);
  const shell = await fetch(origin + "/", { signal: AbortSignal.timeout(3000) });
  assert(shell.ok && (await shell.text()).includes('<div id="root"'), "PWA shell missing");
  server.assertRunning();
  const db = join(scratch, "data/palmagent.db");
  assert(existsSync(db), "scratch SQLite database missing");
  assert.equal(statSync(join(scratch, "data")).mode & 0o777, 0o700);
  assert.equal(statSync(db).mode & 0o777, 0o600);
  assert.equal(readFileSync(configPath, "utf8"), savedPreferences, "starting the service preserves preferences");

  // The installed package's read-only planner uses fake registry metadata. No
  // systemd, real global install, or plugin-manager state is touched.
  const fakeBin = join(scratch, "registry-bin");
  mkdirSync(fakeBin);
  const target = `${major}.${minor + 1}.0`;
  writeFileSync(join(fakeBin, "npm"), `#!${process.execPath}\nif (process.argv[2] !== 'view') process.exit(1);\nconsole.log(JSON.stringify(${JSON.stringify(target)}));\n`, { mode: 0o700 });
  const manifest = join(scratch, "installed-plugin.json");
  writeFileSync(manifest, JSON.stringify({ name: "palmagent", version: pkg.version }));
  const installEnv = join(scratch, "data/install.env");
  writeFileSync(installEnv, ["MODE=package", "RUN_USER=palmagent", "RUN_GROUP=palmagent", "DOMAIN=palmagent.example.com", `PKG_DIR=${join(scratch, "node_modules", pkg.name)}`, `DATA_DIR=${join(scratch, "data")}`, ""].join("\n"));
  const beforePlan = readFileSync(installEnv, "utf8");
  const updateSettings = await (await fetch(origin + "/api/settings/updates", { signal: AbortSignal.timeout(10_000) })).json();
  assert.equal(updateSettings.currentVersion, pkg.version, "settings report the running server's embedded version");
  assert.equal(updateSettings.settings.channel, "stable", "packed web/CLI bridge reads the shared preferences");
  assert.equal(updateSettings.settings.autoUpdate, false);
  const unauthenticatedChange = await fetch(origin + "/api/settings/updates", {
    method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ autoUpdate: true }),
  });
  assert.equal(unauthenticatedChange.status, 403, "host settings cannot be changed with auth disabled");
  const plan = JSON.parse(execFileSync(bin, ["update", "--plan", "--data-dir", join(scratch, "data"), "--plugin-manifest", manifest], {
    cwd: scratch, env: { ...env, PATH: fakeBin + ":" + env.PATH }, encoding: "utf8",
  }));
  assert.equal(plan.targetVersion, target);
  assert.equal(plan.plugins[0].action, "update");
  assert.equal(plan.automaticEligible, false);
  execFileSync(bin, ["auto-update", "enable", "--dry-run", "--data-dir", join(scratch, "data")], { env, encoding: "utf8" });
  assert.equal(readFileSync(installEnv, "utf8"), beforePlan);
  assert.equal(readFileSync(configPath, "utf8"), savedPreferences);
  assert(!existsSync(join(scratch, "data/update-result.json")), "planning never creates an update receipt");
  // Exercise the actual bundled access bridge with a fake registry and privilege
  // tool. The incompatible target can be discovered but never installed.
  writeFileSync(join(fakeBin, "sudo"), "#!/bin/sh\nexit 0\n", { mode: 0o700 });
  writeFileSync(installEnv, beforePlan.replace("RUN_USER=palmagent", `RUN_USER=${userInfo().username}`));
  const accessEnv = { ...env, PATH: fakeBin + ":" + env.PATH };
  const access = (action) => JSON.parse(execFileSync(bin, ["update-settings", action,
    "--data-dir", join(scratch, "data"), "--expected-db", db], { cwd: scratch, env: accessEnv, encoding: "utf8" }));
  const visit = access("visit");
  assert.equal(visit.ok, true);
  assert.equal(visit.state.settings.discovery.targetVersion, target);
  assert.equal(visit.state.settings.discovery.eligible, false);
  assert.equal(visit.state.settings.pending, null);
  writeFileSync(join(fakeBin, "npm"), "#!/bin/sh\nexit 1\n", { mode: 0o700 });
  assert.deepEqual(access("visit").state.settings.discovery, visit.state.settings.discovery, "a repeat access reuses cached availability");
  assert.equal(access("check").state.settings.discovery.error, true, "Check again reaches the registry instead of rereading status");
  execFileSync(bin, ["update-request", "--data-dir", join(scratch, "data")], { env: accessEnv, encoding: "utf8" });
  assert(!existsSync(join(scratch, "data/update-result.json")), "checking does not create an installation result");
  await smokeRetainedView(installed, scratch, process.env);
  console.log("[smoke] PASS: packed CLI, access checks, isolated SQLite, and PWA");
} finally {
  await server?.stop();
  rmSync(scratch, { recursive: true, force: true });
}
