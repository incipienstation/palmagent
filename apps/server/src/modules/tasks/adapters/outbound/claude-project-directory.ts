import { join, resolve } from "node:path";

export function claudeProjectDirectory(home: string, cwd: string) {
  const path = resolve(cwd);
  let key = path.replace(/[^a-zA-Z0-9]/g, "-");
  // Claude Code shortens long project keys with a base-36 hash of the original path.
  if (key.length > 200) {
    let hash = 0;
    for (let i = 0; i < path.length; i++) hash = (Math.imul(hash, 31) + path.charCodeAt(i)) | 0;
    key = key.slice(0, 200) + "-" + Math.abs(hash).toString(36);
  }
  return join(home, "projects", key);
}
