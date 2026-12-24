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
