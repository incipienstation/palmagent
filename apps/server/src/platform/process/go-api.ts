import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export function goApiBinary(release: string, name = `${process.platform}-${process.arch}`): string {
  const manifest = JSON.parse(readFileSync(join(release, "daemon", "manifest.json"), "utf8"));
  const path = join(release, "daemon", name, "palmagent-api");
  if (createHash("sha256").update(readFileSync(path)).digest("hex") !== manifest.apiArtifacts?.[name]) {
    throw new Error("API artifact integrity mismatch");
  }
  return path;
}
