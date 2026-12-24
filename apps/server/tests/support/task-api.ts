import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export function taskApiBinary(root: string) {
  if (process.env.PALMAGENT_TEST_TASK_API) return process.env.PALMAGENT_TEST_TASK_API;
  const binary = join(root, "palmagent-api");
  execFileSync("go", ["build", "-mod=readonly", "-o", binary, "./cmd/palmagent-api"], {
    cwd: fileURLToPath(new URL("../../../task-watch/", import.meta.url)), env: { ...process.env, CGO_ENABLED: "0" },
  });
  return binary;
}

export function installScheduler(root: string, release: string) {
  const target = process.platform + "-" + process.arch;
  const dir = join(release, "daemon", target);
  mkdirSync(dir, { recursive: true });
  mkdirSync(join(root, "daemon", "hosts"), { recursive: true, mode: 0o700 });
  const binary = taskApiBinary(root);
  copyFileSync(binary, join(dir, "palmagent-api"));
  return { [target]: createHash("sha256").update(readFileSync(binary)).digest("hex") };
}
