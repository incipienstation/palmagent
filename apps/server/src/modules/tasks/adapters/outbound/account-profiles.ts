import { randomUUID } from "node:crypto";
import { readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { z } from "zod";
import { AGENT_KINDS, installationAccounts, type TaskAccounts, type TaskAccountChange } from "@palmagent/shared";
import { ApplicationError } from "../../../../kernel/errors.js";
import { expandHome } from "../../../../platform/filesystem/paths.js";
import { writePrivateFileAtomic } from "../../../../platform/filesystem/private-files.js";
import type { AccountProfiles } from "../../application/ports/outbound/task-accounts.js";
import { nativeHome } from "./native-session.js";

const profileSchema = z.object({
  id: z.string().min(1), agent: z.enum(AGENT_KINDS), name: z.string().min(1),
  directory: z.string().optional(), enabled: z.boolean(),
}).refine(p => p.id === "local-" + p.agent ? p.directory === undefined : !!p.directory && isAbsolute(p.directory));
const savedSchema = z.object({
  profiles: z.array(profileSchema),
  defaults: z.record(z.string(), z.partialRecord(z.enum(AGENT_KINDS), z.string().min(1))),
});
type Saved = z.infer<typeof savedSchema>;
const invalid = (message: string) => new ApplicationError("bad_request", message);
function readable(path: string) {
  try { return statSync(path).isDirectory(); } catch { return false; }
}

/** The server holding the runtime lock is the only writer. Mutations are synchronous and atomic. */
export class LocalAccountProfiles implements AccountProfiles {
  private readonly path: string;
  constructor(dataDir: string) { this.path = join(dataDir, "task-accounts.json"); }
  private read(): Saved {
    let saved: Saved = { profiles: [], defaults: {} };
    try { saved = savedSchema.parse(JSON.parse(readFileSync(this.path, "utf8"))); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw new ApplicationError("service_unavailable", "Cannot read account settings.");
    }
    for (const account of installationAccounts().accounts) {
      if (!saved.profiles.some(profile => profile.id === account.id)) saved.profiles.push({ id: account.id, agent: account.agent, name: account.name, enabled: true });
    }
    return saved;
  }
  list(): TaskAccounts {
    const { profiles, defaults } = this.read();
    return { accounts: profiles.map(({ id, agent, name, directory, enabled }) => ({
      id, agent, name, enabled, available: !directory || readable(directory),
    })), defaults };
  }
  directory(id: string) {
    const profile = this.read().profiles.find(entry => entry.id === id);
    if (!profile || !profile.enabled) throw invalid("Choose an available account.");
    return profile.directory ?? nativeHome(profile.agent);
  }
  change(change: TaskAccountChange) {
    const saved = this.read();
    if (change.action === "default") {
      const profile = saved.profiles.find(entry => entry.id === change.id);
      if (change.id && (!profile || profile.agent !== change.agent || !profile.enabled || profile.directory && !readable(profile.directory))) throw invalid("Choose an available account.");
      const defaults = saved.defaults[change.repoId] ?? {};
      if (change.id) defaults[change.agent] = change.id;
      else delete defaults[change.agent];
      if (Object.keys(defaults).length) saved.defaults[change.repoId] = defaults;
      else delete saved.defaults[change.repoId];
    } else if (change.action === "add") {
      const input = expandHome(change.directory);
      if (!isAbsolute(input) || !readable(input)) throw invalid("Enter an existing login profile directory on the host.");
      const directory = realpathSync(input);
      if (saved.profiles.some(p => {
        if (p.agent !== change.agent) return false;
        const path = p.directory ?? nativeHome(p.agent);
        return path === directory || readable(path) && realpathSync(path) === directory;
      })) throw invalid("This login profile is already listed.");
      if (saved.profiles.some(p => p.agent === change.agent && p.name === change.name)) throw invalid("Use a distinct account name.");
      saved.profiles.push({ id: randomUUID(), agent: change.agent, name: change.name, enabled: true, directory });
    } else {
      const profile = saved.profiles.find(entry => entry.id === change.id);
      if (!profile) throw invalid("Account no longer exists.");
      if (saved.profiles.some(p => p.id !== profile.id && p.agent === profile.agent && p.name === change.name)) throw invalid("Use a distinct account name.");
      profile.name = change.name;
      profile.enabled = change.enabled;
    }
    writePrivateFileAtomic(this.path, JSON.stringify(saved));
  }
}
