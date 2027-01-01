import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

// The installed release resolves its signed artifact separately. Keep source
// rebuilds incremental and allow a caller to supply an already built peer.
if (process.platform === "linux" && !process.env.PALMAGENT_GO_API) {
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  const target = join(root, "target", "debug");
  mkdirSync(target, { recursive: true });
  const binary = join(target, "palmagent-api");
  execFileSync("go", ["build", "-mod=readonly", "-buildvcs=false", "-o", binary, "./cmd/palmagent-api"], {
    cwd: join(root, "apps", "task-watch"), stdio: "inherit", env: { ...process.env, CGO_ENABLED: "0" },
  });
  process.env.PALMAGENT_GO_API = binary;
}

await import("../src/bootstrap/server.js");
