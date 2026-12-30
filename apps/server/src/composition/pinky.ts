import { nativePinky } from "../modules/pinky/adapters/outbound/native-pinky.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { acquireRuntimeLock } from "../platform/filesystem/update-lock.js";
import { NativeRetainedTurns } from "../modules/tasks/adapters/outbound/native-retained-turns.js";
import { NativeTaskTranscript } from "../modules/tasks/adapters/outbound/native-task-transcript.js";
import { NativeTaskActivity } from "../modules/tasks/adapters/outbound/native-task-activity.js";
import { NativeTaskUsage } from "../modules/tasks/adapters/outbound/native-task-usage.js";
import { createPinkyMemory } from "./pinky-memory.js";
import { createPinkyWorkers } from "./pinky-workers.js";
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
  policy?: Parameters<typeof createAttachmentStorage>[1], native?: { binary: string; failed(): void },
  select?: Parameters<typeof createPinkyWorkers>[4]) {
  const lease = native && acquireRuntimeLock(join(directory, "pinky"));
  if (lease) resources.defer(lease);
  const api = native && { taskApiDir: mkdtempSync(join(tmpdir(), "palmagent-pinky-")) };
  if (api) resources.defer(() => rmSync(api.taskApiDir, { recursive: true, force: true }));
  const path = join(directory, "pinky", "threads.sqlite");
  const db = new Db(path);
  resources.defer(() => db.close());
  if (!db.getRepo(PINKY_WORKSPACE_ID)) db.insertRepo({
    id: PINKY_WORKSPACE_ID, name: "Pinky", path: "", defaultBaseRef: "", vcs: "none", createdAt: 0,
  });
  let workers: ReturnType<typeof createPinkyWorkers> | undefined;
  const owner = native && lease && new NativeRetainedTurns(native.binary, path, lease.fd, native.failed, api?.taskApiDir, () => workers?.wake());
  if (owner) {
    resources.defer(() => owner.close());
    db.selectTaskOwner(owner);
  }
  const hub = new Hub();
  const attachments = createAttachmentStorage(owner?.attachments ?? db, policy);
  resources.defer(() => attachments.close());
  const service = createTaskService(db, hub, supervisor, backend, worktrees, attachments,
    new LocalRepositoryPaths(), new LocalNativeSessionAdapter(path), new NodeIdentifierGenerator(),
    push, () => source.updating, defaults, previews, undefined, undefined, source.voice, source.skillCatalog, limits,
    api ? new NativeTaskUsage(api) : db, api ? new NativeTaskActivity(api) : db,
    api ? new NativeTaskTranscript(api) : undefined, owner);
  // New and legacy Pinky conversations read one preference from the assistant store.
  source.pinkyPreferences = db;
  service.pinkyPreferences = db;
  source.pinkyToolDirectory = directory;
  service.pinkyToolDirectory = directory;
  service.pinkySource = source;
  service.accountProfiles = source.accountProfiles;
  resources.onStop(() => service.beginShutdown());
  const state = owner && nativePinky(request => owner.assistant(request));
  workers = createPinkyWorkers(directory, service, backend, resources, select, source, state);
  const memory = createPinkyMemory(directory, service, source, resources, workers.activity, state);
  return { service, hub, workers, memory };
}
