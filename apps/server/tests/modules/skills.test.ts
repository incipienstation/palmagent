import assert from "node:assert/strict";
import test from "node:test";
import { parseNativeSkills, SkillDiscovery } from "../../src/modules/agents/adapters/outbound/skills.js";
import { SelectedSkillsSchema } from "@palmagent/shared";

const env = { agent: "codex" as const, cwd: "/workspace/project", home: "/agent-home" };
const raw = { data: [{ cwd: env.cwd, skills: [
  { name: "palmagent:doctor", description: "Check the service", path: "/plugins/palmagent/skills/doctor/SKILL.md", scope: "user", pluginId: "palmagent@palmagent", enabled: true },
  { name: "doctor", description: "Project check", path: "/workspace/project/.agents/skills/doctor/SKILL.md", scope: "repo", enabled: true },
  { name: "hidden", path: "/skills/hidden/SKILL.md", enabled: false },
], errors: [] }] };

test("native discovery distinguishes plugin and project skills and hides disabled entries", () => {
  const result = parseNativeSkills(env, raw);
  assert.deepEqual(result.skills.map(skill => skill.name).sort(), ["doctor", "palmagent:doctor"]);
  assert.equal(result.skills.find(s => s.name === "palmagent:doctor")?.pluginId, "palmagent@palmagent");
  const project = result.skills.find(s => s.name === "doctor")!;
  assert.equal(project.source, "repo");
  assert.equal(project.pluginId, undefined);
});

test("Claude command catalogue preserves qualified names and marks only installed plugin namespaces", () => {
  const result = parseNativeSkills({ ...env, agent: "claude" }, { commands: [
    { name: "palmagent:setup", description: "Reconfigure" }, { name: "setup", description: "Project setup" },
    { name: "not invokable", description: "invalid" },
  ] }, ["palmagent@palmagent"]);
  assert.deepEqual(result.skills.map(skill => skill.name).sort(), ["palmagent:setup", "setup"]);
  assert.equal(result.skills.find(s => s.name === "palmagent:setup")?.source, "palmagent");
  assert.equal(result.skills.find(s => s.name === "setup")?.pluginId, undefined);
});

test("selection resolution discards forged paths and metadata; stale choices fail closed", async () => {
  let calls = 0, current = raw;
  const discovery = new SkillDiscovery(async () => { calls++; return current; });
  const [one, two] = await Promise.all([discovery.list(env), discovery.list(env)]);
  assert.equal(calls, 1); assert.deepEqual(one, two);
  const chosen = one.skills.find(skill => skill.name === "palmagent:doctor")!;
  const resolved = await discovery.resolve(env, [{ ...chosen, path: "/secrets", name: "fake", pluginId: "fake" }]);
  assert.deepEqual(resolved, [{ id: chosen.id, name: "palmagent:doctor", path: "/plugins/palmagent/skills/doctor/SKILL.md",
    source: "palmagent", pluginId: "palmagent@palmagent" }]);
  await assert.rejects(discovery.resolve({ ...env, home: "/another-profile" }, [chosen]), /no longer available/);
  current = { data: [{ cwd: env.cwd, skills: [], errors: [] }] };
  await assert.rejects(discovery.resolve(env, [chosen]), /no longer available/);
  assert.equal(await discovery.resolve(env, []), undefined);
  assert.throws(() => SelectedSkillsSchema.parse([chosen, chosen]));
});

test("native discovery tolerates non-object records and preserves its project directory", async (t) => {
  const { mkdtempSync, writeFileSync, existsSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { readNativeSkills } = await import("../../src/modules/agents/adapters/outbound/skills.js");
  const directory = mkdtempSync(join(tmpdir(), "palmagent-skills-"));
  const previousPath = process.env.PATH;
  t.after(() => { process.env.PATH = previousPath; rmSync(directory, { recursive: true, force: true }); });
  process.env.PATH = `${directory}:${previousPath}`;
  const marker = join(directory, "project-marker");
  writeFileSync(marker, "caller-owned");
  writeFileSync(join(directory, "codex"), `#!${process.execPath}\nprocess.stdin.resume();
process.stdout.write('null\\n[]\\n42\\ninvalid\\n');
process.stdout.write(JSON.stringify({id:2,result:{cwd:process.cwd()}})+'\\n');
setInterval(()=>{},1000);\n`, { mode: 0o700 });
  assert.deepEqual(await readNativeSkills({ agent: "codex", cwd: directory, home: directory }), { cwd: directory });
  assert.ok(existsSync(marker), "query cleanup must not delete the caller's cwd");
  writeFileSync(join(directory, "codex"), `#!${process.execPath}\nprocess.stdout.write('null\\n');\n`, { mode: 0o700 });
  await assert.rejects(readNativeSkills({ agent: "codex", cwd: directory, home: directory }), /exited before returning/);
  assert.ok(existsSync(marker));
});
