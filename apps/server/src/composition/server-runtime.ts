import { ApplicationError } from "../kernel/errors.js";
import type { NativeRetainedTurns } from "../modules/tasks/adapters/outbound/native-retained-turns.js";
import { schedulePinky } from "./pinky-schedule.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { goAuth } from "../modules/auth/adapters/outbound/go-auth.js";
import { goApiBinary } from "../modules/installation/adapters/outbound/daemon-runtime.js";
import { LocalAccountProfiles } from "../modules/tasks/adapters/outbound/account-profiles.js";
import { NativeReadHttp } from "../modules/installation/adapters/outbound/native-read-http.js";
import { NativeTaskTranscript } from "../modules/tasks/adapters/outbound/native-task-transcript.js";
import { NativeTaskActivity } from "../modules/tasks/adapters/outbound/native-task-activity.js";

import { NativeTaskUsage } from "../modules/tasks/adapters/outbound/native-task-usage.js";
import { startBrain } from "./pinky-brain.js";
import { createPinkyConversations } from "./pinky.js";
import { createTaskService } from "./task-service.js";
import { CodexSharedSessions } from "../modules/agents/adapters/outbound/codex-shared-session.js";
import { webauthn } from "../modules/auth/adapters/outbound/webauthn.js";
import { terminalFiles } from "../modules/terminals/adapters/outbound/terminal-files.js";
import { ResourceScope } from "../kernel/resource-scope.js";
import { TerminalStore } from "../modules/terminals/adapters/outbound/sqlite-terminal-store.js";
import { TerminalService } from "../modules/terminals/application/use-cases/terminal-service.js";
import { terminalPlatform } from "../modules/terminals/adapters/outbound/terminal-platform.js";
import { TerminalTickets } from "../modules/terminals/adapters/inbound/gateway.js";
import { dirname, join } from "node:path";
import { nativeGitHubOAuth, nativePasskeys } from "../modules/auth/adapters/outbound/native-login.js";
import { gitHubOAuth } from "../modules/auth/adapters/outbound/github-oauth.js";
import { GitHubLogin } from "../modules/auth/application/use-cases/github-login.js";
import { AuthService } from "../modules/auth/application/use-cases/auth-service.js";
import { AccountLimitReader } from "../modules/agents/adapters/outbound/account-limits.js";
import { createAttachmentStorage } from "./attachments.js";
import { SkillDiscovery } from "../modules/agents/adapters/outbound/skills.js";
import { VoiceSessions } from "../modules/agents/adapters/outbound/voice.js";
import { CodexSideChats } from "../modules/agents/adapters/outbound/side-chat.js";
import { taskPreviews } from "../modules/tasks/adapters/outbound/task-previews.js";
import { config, validateConfig } from "./config.js";
import { openTaskDatabase } from "./task-database.js";
import { ExecutionBackend } from "../modules/agents/adapters/outbound/execution-client.js";
import { DaemonBackend } from "../modules/agents/adapters/outbound/daemon-client.js";
import { GithubService } from "../modules/tasks/adapters/outbound/github.js";
import { Hub } from "../platform/events/hub.js";
import { InProcessBackend } from "../modules/agents/adapters/outbound/inproc-backend.js";
import { PushService } from "../modules/tasks/adapters/outbound/web-push.js";
import { IndependentRoutines } from "../modules/routines/application/use-cases/independent-routines.js";
import { NativeRoutineRuntime } from "../modules/routines/adapters/outbound/native-routine-runtime.js";
import { RoutineService } from "../modules/routines/application/use-cases/routine-service.js";
import { TaskService } from "../modules/tasks/application/use-cases/task-service.js";
import { ProcessSupervisor } from "../modules/agents/adapters/outbound/supervisor.js";
import type { RunnerBackend } from "../modules/agents/application/ports/inbound/execution.js";
import { WorktreeManager } from "../modules/spaces/adapters/outbound/worktree.js";
import { isUpdateMaintenance } from "../modules/installation/adapters/outbound/update-maintenance.js";
import { ModelCatalogService } from "../modules/agents/adapters/outbound/model-catalog.js";
import { NodeIdentifierGenerator } from "../platform/process/id-generator.js";
import { LocalNativeSessionAdapter } from "../modules/tasks/adapters/outbound/native-session-adapter.js";
import { LocalRepositoryPaths } from "../modules/spaces/adapters/outbound/repository-paths.js";
import { DaemonRoutineScriptRunner } from "../modules/routines/adapters/outbound/daemon-script-runner.js";
import { LocalRoutineScriptRunner } from "../modules/routines/adapters/outbound/local-script-runner.js";

// Retained hosts dispatch Brain in execution-host. Other installations need
// the same dispatch for both the main conversation store and legacy rooms.
function localBrain(backend: RunnerBackend): RunnerBackend {
  return {
    listLive: () => backend.listLive(), release: id => backend.release?.(id), close: () => backend.close?.(),
    agentRunner: agent => ({ agent, start: (args, emit) => args.pinkyTool?.brain
      ? startBrain(agent, args, emit) : backend.agentRunner(agent).start(args, emit) }),
  };
}

async function selectBackend(owner?: NativeRetainedTurns): Promise<RunnerBackend> {
  if (config.executionRelease) {
    if (!config.executionNode) throw new Error("An immutable execution runtime is required");
    return new ExecutionBackend(join(config.dataDir, "executions"), config.executionRelease,
      config.executionNode, config.concurrency, undefined, owner?.openJournal, () => { process.kill(process.pid, "SIGTERM"); });
  }
  if (config.runnerSocket) {
    const daemon = new DaemonBackend(config.runnerSocket);
    try {
      if (await daemon.init()) {
        console.log(`[runner] using daemon backend at ${config.runnerSocket}`);
        return localBrain(daemon);
      }
      throw new Error("Configured runner is unavailable; refusing to start agent processes in the web service");
    } catch (error) { daemon.close(); throw error; }
  }
  return localBrain(new InProcessBackend());
}

// No module-level DB, timers, subprocesses or listeners. Tests can construct the
// HTTP app with isolated dependencies without starting the operational runtime.
export async function createRuntime(runtimeLease: number) {
  validateConfig();
  const resources = new ResourceScope();
  const hub = new Hub();
  const supervisor = new ProcessSupervisor(config.concurrency);
  const worktrees = new WorktreeManager();
  let backend: RunnerBackend | undefined;
  let terminalService: TerminalService | undefined;
  let github: GithubService | undefined;
  try {
    const voice = new VoiceSessions();
    resources.defer(() => voice.close());
    const accountLimits = new AccountLimitReader();
    resources.defer(() => accountLimits.close());
    const nativeRoutines = process.env.PALMAGENT_DAEMON_DATA && config.executionRelease && config.executionNode
      ? new NativeRoutineRuntime(config.dataDir) : undefined;
    if (config.nativeReadHttpPort !== undefined && !nativeRoutines) throw new Error("Direct read HTTP requires a native application runtime");
    const binary = nativeRoutines || (config.executionRelease && config.pushSubject)
      ? goApiBinary(config.executionRelease!) : config.goApi;
    const taskApi = binary ? { taskApiDir: mkdtempSync(join(tmpdir(), "palmagent-api-")) } : undefined;
    if (taskApi) resources.defer(() => rmSync(taskApi.taskApiDir, { recursive: true, force: true }));
    const { db, owner: retainedTurns } = openTaskDatabase(config.dbPath, resources, binary && taskApi ? {
      binary, lease: runtimeLease, directory: taskApi.taskApiDir,
      failed: () => { console.error("Task owner disconnected. Restarting the API to recover retained turns."); process.kill(process.pid, "SIGTERM"); },
    } : undefined);
    backend = await selectBackend(retainedTurns);
    const selectedBackend = backend;
    resources.defer(() => selectedBackend.close?.());
    const push = new PushService(retainedTurns ?? db, config.vapidKeyPath ?? join(dirname(config.dbPath), "vapid.json"), config.pushSubject, retainedTurns);
    resources.defer(() => push.close());
    const attachments = createAttachmentStorage(retainedTurns?.attachments ?? db, config.attachmentStorage);
    resources.defer(() => attachments.close());
    const service = createTaskService(db, hub, supervisor, backend, worktrees, attachments,
      new LocalRepositoryPaths(), new LocalNativeSessionAdapter(config.dbPath), new NodeIdentifierGenerator(),
      push, () => isUpdateMaintenance(config.dbPath), {
      model: { claude: config.claudeModel, codex: config.codexModel },
      effort: { claude: config.claudeEffort, codex: config.codexEffort },
    }, taskPreviews, {
      list: query => terminalService?.list(query) ?? [],
      cleanup: (cwd, taskId, removeWorktree) => terminalService
        ? terminalService.store.cleanup(cwd, taskId, removeWorktree)
        : removeWorktree(),
    }, taskId => github?.onNewPrs(taskId), voice, new SkillDiscovery(), accountLimits, taskApi ? new NativeTaskUsage(taskApi) : db, taskApi ? new NativeTaskActivity(taskApi) : db, taskApi ? new NativeTaskTranscript(taskApi) : undefined, retainedTurns);
    resources.onStop(() => service.beginShutdown());
    service.accountProfiles = new LocalAccountProfiles(config.dataDir);
    service.sharedSessions = new CodexSharedSessions();
    const sideChats = new CodexSideChats();
    service.sideChats = sideChats;
    resources.onStop(() => sideChats.close());
    const terminalStore = new TerminalStore(join(config.dataDir, "terminals"));
    let terminalsOwnStore = false;
    resources.defer(() => { if (!terminalsOwnStore) terminalStore.close(); });
    const terminals = terminalService = new TerminalService(terminalStore,
      terminalPlatform(Boolean(config.executionRelease && config.executionNode)).supervisor,
      { task: id => service.getTask(id), repo: id => db.getRepo(id), cleanup: id => service.cleanupTerminalWorktree(id), updating: () => service.updating },
      config.executionRelease ?? "", config.executionNode ?? "", terminalFiles, () => hub.emitReadChange({ type: "read-change", terminals: true }));
    terminalsOwnStore = true;
    resources.defer(() => terminals.close());
    const pinky = createPinkyConversations(dirname(config.dbPath), service, resources,
      supervisor, backend, worktrees, push, { model: { claude: config.claudeModel, codex: config.codexModel },
        effort: { claude: config.claudeEffort, codex: config.codexEffort } },
      taskPreviews,
      accountLimits, config.attachmentStorage, binary ? { binary,
        failed() { console.error("Pinky owner disconnected. Restarting the coordinator."); process.kill(process.pid, "SIGTERM"); },
      } : undefined);
    await service.init();
    await pinky.service.init();
    const scriptRunner = process.env.PALMAGENT_DAEMON_DATA && config.executionRelease && config.executionNode
      ? new DaemonRoutineScriptRunner(config.dataDir, config.executionRelease, config.executionNode, worktrees)
      : new LocalRoutineScriptRunner(worktrees);
    if (nativeRoutines) {
      const status = await nativeRoutines.connect(config.executionRelease!);
      if (status.agentRoutines !== 1) throw new Error("This release requires native agent routine support");
      const readHttp = new NativeReadHttp(config.dataDir);
      if (config.nativeReadHttpPort !== undefined) {
        if (status.taskTranscriptSteps !== 1) throw new Error("This release requires native Task transcript step support");
        if (status.taskTranscript !== 1) throw new Error("This release requires native Task transcript support");
        if (status.taskActivityDetails !== 1) throw new Error("This release requires native Task activity support");
        if (status.taskUsage !== 1) throw new Error("This release requires native Task usage support");
        if (status.taskReadHttp !== 1) throw new Error("This release requires native read HTTP support");
        if (status.routineWriteHttp !== 1) throw new Error("This release requires native routine write HTTP support");
        // Production event batches already refresh their projection before commit. Repair
        // retained dirty rows once at startup, before the direct listener admits reads.
        for (const task of db.listTasks()) db.prepareConversation(task.taskId);
        resources.onStop(() => readHttp.shutdown());
        await readHttp.configure({ port: config.nativeReadHttpPort, authEnabled: config.authEnabled,
          cookieName: config.cookieName, sessionTtlMs: config.sessionTtlMs, authOrigin: config.authOrigin });
      } else if (status.taskReadHttp === 1) {
        // A retained application may have been enabled by the previous API owner.
        await readHttp.configure(null);
      }
    }
    const localRoutines = new RoutineService(db, service, new NodeIdentifierGenerator(), scriptRunner, hub);
    const routines = nativeRoutines ? new IndependentRoutines(localRoutines, nativeRoutines, hub, service) : localRoutines;
    if (routines instanceof IndependentRoutines) await routines.initialize();
    resources.defer(() => routines.stop());
    github = new GithubService(service, config.githubToken, taskApi);
    resources.onStop(() => github?.stop());
    const authStore = retainedTurns ? goAuth(body => retainedTurns.requestAuth(body), work => retainedTurns.transaction(work)) : undefined;
    if (authStore) authStore.observeSessions = change => db.auth.observeSessions(change);
    const passkeys = retainedTurns ? nativePasskeys(body => retainedTurns.requestAuth(body)) : webauthn;
    const oauth = retainedTurns && taskApi ? nativeGitHubOAuth(body => retainedTurns.requestAuth(body), taskApi) : gitHubOAuth();
    const auth = new AuthService(authStore ?? db.auth, config, passkeys,
      new GitHubLogin(authStore ?? db.auth, authStore ?? db.gitHubBindings, oauth, passkeys.token, config.authOrigin));
    const modelCatalog = new ModelCatalogService();
    return {
      db, hub, service, pinky, auth, push, routines, modelCatalog, config, terminals, terminalTickets: new TerminalTickets(retainedTurns && ((token, id) => {
        const record = terminals.get(id);
        if (!terminals.capabilities().available || record.state !== "running") throw new ApplicationError("conflict", "Terminal is not running");
        return retainedTurns.terminalTicket(token, id, record.directory);
      })),
      taskApi, apiBinary: binary, goGateway: Boolean(taskApi),
      spaceCatalog: { getRepoByPath: db.getRepoByPath, discoveredRepoIds: retainedTurns?.spaces.discoveredRepoIds ?? db.discoveredRepoIds },
      start() {
        routines.start(); github?.start(); terminals.start(); pinky.workers.start();
        schedulePinky(service, hub, pinky, resources, taskApi);
      },
      close: () => resources.close(),
    };
  } catch (error) { return resources.fail(error); }
}
