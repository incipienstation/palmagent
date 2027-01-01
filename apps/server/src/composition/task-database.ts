import type { ResourceScope } from "../kernel/resource-scope.js";
import { NativeRetainedTurns } from "../modules/tasks/adapters/outbound/native-retained-turns.js";
import { Db } from "./database.js";

interface NativeDatabase {
  binary: string;
  lease: number;
  directory: string;
  failed(): void;
  jobsChanged?(): void;
}

/** Create the private file and WAL, then migrate under the inherited lease
 * before any feature prepares statements or hydrates cached state. */
export function openTaskDatabase(path: string, resources: ResourceScope, native?: NativeDatabase) {
  let owner: NativeRetainedTurns | undefined;
  const db = new Db(path, native ? () => {
    const peer = new NativeRetainedTurns(native.binary, path, native.lease, native.failed, native.directory, native.jobsChanged);
    resources.defer(() => peer.close());
    peer.bootstrap();
    owner = peer;
  } : undefined);
  resources.defer(() => db.close());
  if (owner) db.selectTaskOwner(owner);
  return { db, owner };
}
