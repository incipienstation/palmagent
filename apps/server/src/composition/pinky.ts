import { createPinkyWorkers } from "./pinky-workers.js";
import { startBrain } from "./pinky-brain.js";
import { join } from "node:path";
import { PINKY_WORKSPACE_ID } from "@palmagent/shared";
import { ResourceScope } from "../kernel/resource-scope.js";
import { Hub } from "../platform/events/hub.js";
import { NodeIdentifierGenerator } from "../platform/process/id-generator.js";
import { LocalRepositoryPaths } from "../modules/spaces/adapters/outbound/repository-paths.js";
import { LocalNativeSessionAdapter } from "../modules/tasks/adapters/outbound/native-session-adapter.js";
import type { TaskService } from "../modules/tasks/application/use-cases/task-service.js";
import { createAttachmentStorage } from "./attachments.js";
import { createTaskService } from "./task-service.js";
import { Db } from "./database.js";

type Dependencies = Parameters<typeof createTaskService>;

/** Uses the conversation engine with separate storage, events and attachments. */
export function createPinkyConversations(directory: string, source: TaskService, resources: ResourceScope,
  supervisor: Dependencies[2], backend: Dependencies[3], worktrees: Dependencies[4], push: Dependencies[9],
  defaults?: Dependencies[11], previews?: Dependencies[12], limits?: Dependencies[17],
  policy?: Parameters<typeof createAttachmentStorage>[1]) {
  const path = join(directory, "pinky", "threads.sqlite");
  const db = new Db(path);
  resources.defer(() => db.close());
  if (!db.getRepo(PINKY_WORKSPACE_ID)) db.insertRepo({
    id: PINKY_WORKSPACE_ID, name: "Pinky", path: "", defaultBaseRef: "", vcs: "none", createdAt: 0,
  });
  const hub = new Hub();
  const attachments = createAttachmentStorage(db, policy);
  resources.defer(() => attachments.close());
  // Managed installs admit the turn to the retained host. Local development
  // uses the same Brain in process without claiming restart survival.
  const runner: Dependencies[3] = backend.independent ? backend : {
    listLive: () => backend.listLive(), release: id => backend.release?.(id),
    agentRunner: agent => ({ agent, start: (args, emit) => args.pinkyTool?.brain
      ? startBrain(agent, args, emit) : backend.agentRunner(agent).start(args, emit) }),
  };
  const service = createTaskService(db, hub, supervisor, runner, worktrees, attachments,
    new LocalRepositoryPaths(), new LocalNativeSessionAdapter(path), new NodeIdentifierGenerator(),
    push, () => source.updating, defaults, previews, undefined, undefined, source.voice, source.skillCatalog, limits);
  // New and legacy Pinky conversations read one preference from the assistant store.
  source.pinkyPreferences = db;
  service.pinkyPreferences = db;
  source.pinkyToolDirectory = directory;
  service.pinkyToolDirectory = directory;
  service.pinkySource = source;
  service.accountProfiles = source.accountProfiles;
  resources.onStop(() => service.beginShutdown());
  return { service, hub, workers: createPinkyWorkers(directory, service, backend, resources) };
}
