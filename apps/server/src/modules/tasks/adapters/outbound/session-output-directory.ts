import { constants } from "node:fs";
import { lstat, mkdir, open, realpath } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import type { PreviewSession } from "../../application/ports/outbound/attachments.js";
import { claudeProjectDirectory } from "./claude-project-directory.js";

/** The caller supplies the resolved provider home on both the CLI and preview paths. */
export function sessionOutputPath(session: PreviewSession, cwd: string): string {
  if (session.agent === "antigravity") throw new Error("Session file previews are unavailable for Antigravity.");
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(session.sessionId)) {
    throw new Error("A preview requires a native session UUID");
  }
  return session.agent === "claude"
    ? join(claudeProjectDirectory(session.home, cwd), session.sessionId, "tool-results")
    : join(session.home, "generated_images", session.sessionId);
}

export async function sessionOutputDirectory(session: PreviewSession & { cwd: string }, ensure: boolean): Promise<string> {
  const home = await realpath(session.home);
  const output = sessionOutputPath({ ...session, home }, session.cwd);
  let base = home;
  if (session.agent === "claude") {
    base = dirname(dirname(output));
    const transcript = join(base, session.sessionId + ".jsonl");
    const stat = await lstat(transcript).catch(error => {
      if (error.code !== "ENOENT") throw error;
      return undefined;
    });
    if (!stat?.isFile()) {
      throw new Error("Cannot find this Claude session in its project. Pass --cwd with the session's original working directory.");
    }
  }

  // Pin the parent while creating each component on the supported Linux host.
  // A redirected project or session directory must never receive preview files.
  const flags = constants.O_DIRECTORY | constants.O_NOFOLLOW;
  let directory = await open(base, flags);
  try {
    if (await realpath(`/proc/self/fd/${directory.fd}`) !== base) throw new Error("Session directory is redirected");
    for (const part of relative(base, output).split(sep)) {
      const child = `/proc/self/fd/${directory.fd}/${part}`;
      if (ensure) {
        try { await mkdir(child, { mode: 0o700 }); }
        catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
      }
      let next;
      try { next = await open(child, flags); }
      catch (error) {
        if (!ensure && (error as NodeJS.ErrnoException).code === "ENOENT") return output;
        throw error;
      }
      await directory.close();
      directory = next;
    }
    if (await realpath(output) !== output) throw new Error("Session directory is redirected");
    return output;
  } finally { await directory.close(); }
}
