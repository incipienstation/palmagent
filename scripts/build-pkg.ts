// Build the single distributable npm package into build/pkg/.
//
//   pnpm pkg:build          # bundle + assemble build/pkg/
//   pnpm pkg:pack           # the above, then `npm pack` → a tarball
//
// Output (build/pkg/): cli.js (release CLI), cli-launcher.js (the bin), server.js, runner-daemon.js (all
// esbuild-bundled ESM, with @palmagent/shared bundled IN), web/ (the
// prebuilt PWA), and a generated package.json.
//
// Native / self-contained deps (better-sqlite3, @simplewebauthn/server,
// node-pty) are kept EXTERNAL and listed as real dependencies so npm
// fetches/rebuilds them on the consuming host. We never bundle the .node.
//
// The generated package is private by default. Candidate automation may set
// PKG_PUBLISHABLE=1 to inspect the real manifest, but publishing still requires
// the protected Trusted Publishing workflow.
import { build, type Plugin } from "esbuild";
import { importNativeArtifacts } from "./lib/native-artifacts.mjs";
import { resolveDependency } from "./lib/portable-dependencies.mjs";
import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve as resolvePath } from "node:path";
import { fileURLToPath } from "node:url";
import { cliHelp } from "../apps/server/src/bootstrap/cli-help.js";
import { AGENT_CLI_COMPATIBILITY } from "../packages/shared/src/compatibility.js";
import { BRANDING } from "../packages/shared/src/branding.js";
import { DISTRIBUTION } from "../packages/shared/src/distribution.js";

const ROOT = resolvePath(dirname(fileURLToPath(import.meta.url)), "..");
const SERVER = join(ROOT, "apps", "server");
const WEB_DIST = join(ROOT, "apps", "web", "dist");
const OUT = join(ROOT, "build", "pkg");

// NodeNext source uses explicit ".js" specifiers that actually resolve to ".ts"
// on disk. esbuild won't rewrite those, so map relative ".js" → ".ts" when a
// sibling .ts exists (leaves real .js files and bare specifiers alone).
const tsResolve: Plugin = {
  name: "nodenext-js-to-ts",
  setup(b) {
    b.onResolve({ filter: /\.js$/ }, (args) => {
      if (!args.path.startsWith(".")) return; // bare specifier / external
      const ts = join(args.resolveDir, args.path.replace(/\.js$/, ".ts"));
      return existsSync(ts) ? { path: ts } : undefined;
    });
  },
};

// External: native (better-sqlite3) + libs with their own runtime deps we'd
// rather npm install than inline. These become `dependencies` of the package.
const EXTERNAL = ["better-sqlite3", "@simplewebauthn/server", "node-pty", "ws"];

const common = {
  bundle: true,
  platform: "node" as const,
  format: "esm" as const,
  target: "node22",
  external: EXTERNAL,
  plugins: [tsResolve],
  define: {
    __PALMAGENT_SQL__: JSON.stringify(Object.fromEntries(["product", "queues", "journal"].map(name =>
      [name, readFileSync(join(ROOT, "apps/task-watch/internal/schema", name + ".sql"), "utf8")]))),
  },
  logLevel: "info" as const,
  sourcemap: false,
  // Minification keeps the self-hosted bundle compact. The source remains public
  // and the assembled tarball is leak-scanned independently.
  minify: true,
};

/** Collect notices from the packages embedded in the upstream esbuild artifact.
 * The native Codex distribution is external and is never copied into Palmagent. */
function codexBridgeNotices(root: string, bundle: string): string {
  const embedded = new Set(Array.from(bundle.matchAll(/^\/\/ node_modules\/((?:@[^/]+\/)?[^/]+)\//gm), match => match[1]));
  const visited = new Set<string>();
  const notices: string[] = [];
  function collect(directory: string) {
    if (visited.has(directory)) return;
    visited.add(directory);
    const manifest = JSON.parse(readFileSync(join(directory, "package.json"), "utf8"));
    const filename = readdirSync(directory).find(name => /^licen[cs]e(?:\.\w+)?$/i.test(name));
    if (!filename) throw new Error(`Missing license for ${manifest.name}`);
    notices.push(manifest.name + "\n" + readFileSync(join(directory, filename), "utf8"));
    for (const dependency of Object.keys({ ...manifest.dependencies, ...manifest.peerDependencies })) {
      if (embedded.has(dependency)) collect(resolveDependency(dependency, directory));
    }
  }
  collect(root);
  return notices.join("\n\n");
}

async function main(): Promise<void> {
  console.log(`[build-pkg] cleaning ${OUT}`);
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });

  if (process.env.PALMAGENT_PACKAGE_NATIVE !== "none") {
    if (process.env.PALMAGENT_NATIVE_ARTIFACTS) {
      importNativeArtifacts(process.env.PALMAGENT_NATIVE_ARTIFACTS, join(ROOT, "build", "daemon"), {
        version: JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version,
        sourceCommit: execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim(),
        platforms: process.env.PALMAGENT_NATIVE_PLATFORM ? [process.env.PALMAGENT_NATIVE_PLATFORM] : undefined,
      });
    } else {
      execFileSync(process.execPath, [join(ROOT, "scripts", "build-daemon.mjs")], { cwd: ROOT, stdio: "inherit" });
    }
    cpSync(join(ROOT, "build", "daemon"), join(OUT, "daemon"), { recursive: true });
  }

  const git = (...args: string[]) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();
  const buildInfo = {
    version: JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version,
    agentCliCompatibility: AGENT_CLI_COMPATIBILITY,
    sourceCommit: git("rev-parse", "HEAD"),
    dirty: git("status", "--porcelain", "--untracked-files=normal") !== "",
  };
  console.log("[build-pkg] bundling server / runner-daemon / cli …");
  // Retained hosts can outlive the server. Each producer needs its own immutable build identity.
  for (const entry of ["server", "execution-host", "provider", "terminal-host"]) {
    await build({
      ...common,
      entryPoints: [join(SERVER, `src/bootstrap/${entry}.ts`)],
      define: { ...common.define, __PALMAGENT_BUILD__: JSON.stringify(buildInfo) },
      outfile: join(OUT, `${entry}.js`),
    });
  }
  await build({
    ...common,
    entryPoints: [join(SERVER, "src/bootstrap/runner-daemon.ts")],
    outfile: join(OUT, "runner-daemon.js"),
  });
  await build({
    ...common,
    entryPoints: [join(SERVER, "src/bootstrap/cli-launcher.ts")],
    outfile: join(OUT, "cli-launcher.js"),
    banner: { js: "#!/usr/bin/env node" },
  });

  for (const entry of ["cli", "view", "update-gateway", "execution-launcher", "terminal-launcher", "routine-host"]) {
    await build({ ...common, entryPoints: [join(SERVER, `src/bootstrap/${entry}.ts`)], outfile: join(OUT, `${entry}.js`) });
  }
  // Package the ACP bridge with the supported Node runtime. It launches the
  // account's installed Claude executable, so its optional CLI binary is redundant.
  const bridgeRoot = resolveDependency("@agentclientprotocol/claude-agent-acp", SERVER);
  await build({ ...common, entryPoints: [join(bridgeRoot, "dist/index.js")], outfile: join(OUT, "claude-agent-acp.mjs") });
  const notices = [
    [bridgeRoot, "LICENSE"],
    [resolveDependency("@agentclientprotocol/sdk", bridgeRoot), "LICENSE"],
    [resolveDependency("@anthropic-ai/claude-agent-sdk", bridgeRoot), "LICENSE.md"],
    [resolveDependency("diff", bridgeRoot), "LICENSE"],
    [resolveDependency("zod", bridgeRoot), "LICENSE"],
  ].map(([directory, file]) => JSON.parse(readFileSync(join(directory, "package.json"), "utf8")).name
    + "\n" + readFileSync(join(directory, file), "utf8"));
  writeFileSync(join(OUT, "claude-agent-acp.LICENSE.txt"), notices.join("\n\n"));
  // The upstream Codex bridge is already bundled. CODEX_PATH selects the host's CLI.
  const codexBridge = resolveDependency("@agentclientprotocol/codex-acp", SERVER);
  cpSync(join(codexBridge, "dist/index.js"), join(OUT, "codex-acp.mjs"));
  writeFileSync(join(OUT, "codex-acp.LICENSE.txt"), codexBridgeNotices(codexBridge, readFileSync(join(codexBridge, "dist/index.js"), "utf8")));
  await build({ ...common, entryPoints: [join(SERVER, "src/modules/tasks/adapters/outbound/claude-session-titles.mjs")],
    outfile: join(OUT, "claude-session-titles.mjs") });
  writeFileSync(join(OUT, "runtime-contract.json"), JSON.stringify({ executionProtocol: 1, productStorage: 1, applicationApi: 1, terminalProtocol: 1, hostSetup: 1, terminalDiagnostics: 1, viewControl: 1, updateAdmission: 1, standaloneUpdate: 1, taskStorage: 1, daemonProtocol: 1, routineProtocol: 1, ingressOwner: "plugin" }) + "\n");

  // Static assets: require and copy the built PWA.
  if (!existsSync(join(WEB_DIST, "index.html"))) {
    throw new Error(
      "[build-pkg] apps/web/dist missing — run `pnpm --filter @palmagent/web build` first",
    );
  }
  cpSync(WEB_DIST, join(OUT, "web"), { recursive: true });
  console.log("[build-pkg] copied web/ (PWA dist)");

  // Generated package.json — product identity comes from BRANDING, while the
  // root private package version is the single release-version source.
  const rootPkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  const serverPkg = JSON.parse(
    readFileSync(join(SERVER, "package.json"), "utf8"),
  );
  const pick = (name: string): string => {
    const v = serverPkg.dependencies?.[name];
    if (!v)
      throw new Error(
        `[build-pkg] expected ${name} in apps/server dependencies`,
      );
    return v;
  };
  const version = String(rootPkg.version ?? "");
  if (
    !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(version) ||
    version === "0.0.0"
  ) {
    throw new Error(
      `[build-pkg] root package version must be a releasable SemVer, got ${JSON.stringify(version)}`,
    );
  }
  const publishable = process.env.PKG_PUBLISHABLE === "1";
  writeFileSync(join(OUT, "cli-contract.json"), JSON.stringify({ version, stateDirName: BRANDING.stateDirName,
    help: cliHelp(version), agents: AGENT_CLI_COMPATIBILITY }) + "\n");
  writeFileSync(join(OUT, "build-info.json"), JSON.stringify(buildInfo, null, 2) + "\n");

  const pkg = {
    name: BRANDING.packageName,
    version,
    palmagent: { agentCliCompatibility: AGENT_CLI_COMPATIBILITY },
    description: `${BRANDING.productName} — self-hosted Claude Code + Codex dispatcher`,
    type: "module",
    license: "MIT",
    keywords: ["self-hosted", "agent", "claude", "codex", "pwa"],
    repository: {
      type: "git",
      url: `git+${DISTRIBUTION.repositoryUrl}.git`,
    },
    homepage: `${DISTRIBUTION.repositoryUrl}#readme`,
    bugs: { url: `${DISTRIBUTION.repositoryUrl}/issues` },
    // Hard block against accidental publish until launch (PKG_PUBLISHABLE=1).
    private: !publishable,
    bin: { [BRANDING.cliName]: "./cli-launcher.js" },
    files: [
      "cli.js",
      "cli-launcher.js",
      "cli-contract.json",
      "server.js",
      "view.js",
      "update-gateway.js",
      "runner-daemon.js",
      "terminal-host.js",
      "routine-host.js",
      "terminal-launcher.js",
      "execution-host.js",
      "provider.js",
      "codex-acp.mjs",
      "codex-acp.LICENSE.txt",
      "claude-agent-acp.mjs",
      "claude-session-titles.mjs",
      "claude-agent-acp.LICENSE.txt",
      "execution-launcher.js",
      "runtime-contract.json",
      "daemon",
      "build-info.json",
      "web",
      "README.md",
      "LICENSE",
    ],
    engines: { node: ">=22" },
    publishConfig: { access: "public" },
    dependencies: {
      "ws": pick("ws"),
      "node-pty": pick("node-pty"),
      "better-sqlite3": pick("better-sqlite3"),
      "@simplewebauthn/server": pick("@simplewebauthn/server"),
    },
    // Refuse every accidental local or CI publication until the publish workflow
    // and npm trusted publisher are separately approved.
    scripts: {
      prepublishOnly:
        "node -e \"const p=require('./package.json');if(p.version.includes('-')||process.env.ALLOW_PUBLISH!=='1'){console.error('npm publication requires an authorized Stable release');process.exit(1)}\"",
    },
  };
  writeFileSync(join(OUT, "package.json"), JSON.stringify(pkg, null, 2) + "\n");

  // A self-contained README. It references ONLY what the tarball actually ships +
  // the CLI's own commands — no `docs/…` path (the docs are not in the package) and
  // no repo/handle. `<cli> --help`/`doctor` are the in-package guidance surface.
  const cli = BRANDING.cliName;
  const readme = [
    `# ${BRANDING.productName}`,
    "",
    "Self-hosted dispatcher that drives the Claude Code and Codex CLIs headless on your own",
    "host, normalizes their two event streams into one schema, and serves an installable,",
    "mobile-first PWA over SSE (read) + REST (control).",
    "",
    "## Requirements",
    "",
    "- Node.js >= 22",
    "- At least one of the `claude` or `codex` CLIs on PATH and authenticated",
    "- A public domain pointing at this host (TLS + passkey auth need a real https origin)",
    "- Linux x64 or arm64 with cgroup v2 and systemd for boot integration",
    "- sudo for initial bootstrap/host setup; normal daemon execution and updates run as the installation owner",
    "",
    "## Quickstart",
    "",
    "Use the Palmagent operator plugin in Claude Code or Codex to install and manage the service.",
    "The plugin handles CLI installation and commands internally; users do not run this CLI directly.",
    "Ask the plugin to install Palmagent, show settings, choose Preview, or update the service.",
    "",
    "Stable is the default for new users. Preview is an explicit choice available to everyone.",
    "Both plugins share ~/.palmagent/config.json; settings survive updates and service reinstalls.",
    "Changing the saved channel does not deploy a release. Updates refuse downgrades and",
    "prereleases on Stable; a missing Stable release does not fall back to Preview.",
    "Ask the plugin to enable access-triggered automatic updates within the current compatibility line.",
    "Agent executions, terminals and daemon-managed routine scripts survive application updates.",
    "Existing systemd installations migrate through setup after their executions and terminals finish.",
    "Automatic updates are off by default; a required plugin change or failed installation needs attention.",
    "",
    "Linux package installations include persistent Task and Space shells. Use the web app",
    "or run `palmagent terminal --help` for interactive CLI access. Ctrl+] detaches;",
    "closing a viewer leaves the shell running. No separate terminal server is required.",
    "",
    "## Internal commands",
    "",
    `- \`${cli} config\`     Shared user settings: get, init, set --channel stable|preview`,
    `- \`${cli} auto-update\` Access-triggered updates: enable, disable, status`,
    `- \`${cli} install\`    Install the application runtime; the plugin configures proxy/TLS`,
    `- \`${cli} setup\`      Reconfigure the application runtime and public domain`,
    `- \`${cli} view status|restart\`  Inspect or restart PWA files while API and Tasks stay running`,
    `- \`${cli} doctor\`     Diagnose the local application runtime`,
    `- \`${cli} connection\` Read-only public origin and upstream contract as JSON`,
    `- \`${cli} update\`     \`--plan\` resolves package/plugin actions; \`--pull\` applies with installed plugin manifests`,
    `- \`${cli} uninstall\`  Remove application units; preserve proxy/TLS (data preserved unless \`--purge\`)`,
    `- \`${cli} passkey\`    Mint a fresh device-enroll link`,
    "",
    `Run \`${cli} --help\` for the full option list.`,
    "",
  ].join("\n");
  writeFileSync(join(OUT, "README.md"), readme);
  cpSync(join(ROOT, "LICENSE"), join(OUT, "LICENSE"));

  // Fail closed on secret matches in the assembled public
  // tarball surface. Output contains locations only, never matched values.
  console.log("[build-pkg] leak-scanning build/pkg …");
  execFileSync(
    process.execPath,
    [join(ROOT, "scripts", "pkg-leakcheck.mjs"), OUT],
    { stdio: "inherit" },
  );

  console.log(
    `[build-pkg] done → ${OUT}  (private=${pkg.private}, bin=${BRANDING.cliName})`,
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
