import type { Dispatch, SetStateAction } from "react";
import { CreateTaskSchema, type CreateTaskRequest } from "@palmagent/shared/requests";
import { useActionState } from "./action-state";
import { attachmentBlob, type DraftAttachment } from "./images";
import { readBrowserDraft, writeBrowserDraft } from "./update-state";
import { cacheSession, onCacheSessionReset } from "./query-lifecycle";

export type NewChatSubmission = {
  request: CreateTaskRequest & { clientRequestId: string };
  draft: string;
  status: "sending" | "unknown" | "rejected";
  error?: string;
  stop?: boolean;
};
export class SubmissionCheckpointError extends Error {}
function slot(key: string) {
  return { key, restored: null as NewChatSubmission | null, checkpoint: undefined as string | undefined,
    pending: Promise.resolve() };
}
const dispatch = slot("dispatch:submission");
const pinky = slot("pinky:submission");
type Slot = ReturnType<typeof slot>;

function decode(saved: NewChatSubmission | null): NewChatSubmission | null {
  const request = CreateTaskSchema.safeParse(saved?.request);
  if (!request.success || !request.data.clientRequestId || typeof saved?.draft !== "string") return null;
  const images = request.data.images?.map((image, index) => {
    const blob = saved.request.images?.[index] && attachmentBlob(saved.request.images[index]);
    return blob instanceof Blob ? { ...image, blob } as DraftAttachment : image;
  });
  return { request: { ...request.data, images, clientRequestId: request.data.clientRequestId }, draft: saved.draft,
    status: saved.status === "rejected" ? "rejected" : "unknown", stop: saved.stop === true,
    error: "Your first message has been preserved. Check its status or retry." };
}
async function restore(state: Slot): Promise<void> {
  let saved;
  try { saved = JSON.parse(sessionStorage.getItem(state.key) ?? "null"); } catch { return; }
  if (typeof saved?.checkpoint === "string") {
    state.checkpoint = saved.checkpoint;
    state.restored = decode(await readBrowserDraft(state.checkpoint!) as NewChatSubmission | null);
  } else state.restored = decode(saved); // Migrate older JSON checkpoints on the next write.
}
export async function restoreNewChatSubmission(): Promise<void> {
  await Promise.all([restore(dispatch), restore(pinky)]);
  if (dispatch.restored?.request.origin === "pinky" && !pinky.restored) {
    pinky.restored = dispatch.restored;
    pinky.checkpoint = dispatch.checkpoint;
    try {
      const old = sessionStorage.getItem(dispatch.key);
      if (old) sessionStorage.setItem(pinky.key, old);
      sessionStorage.removeItem(dispatch.key);
    } catch { /* The loaded checkpoint remains available in this tab. */ }
    dispatch.restored = null;
    dispatch.checkpoint = undefined;
  }
}

function persist(state: Slot, value: NewChatSubmission | null): void {
  const id = state.checkpoint ??= crypto.randomUUID();
  const generation = cacheSession();
  if (!value) { try { sessionStorage.removeItem(state.key); } catch { /* unavailable */ } }
  state.pending = state.pending.catch(() => {}).then(async () => {
    if (!value) {
      await writeBrowserDraft(id, null);
      return;
    }
    if (generation !== cacheSession()) return;
    try {
      await writeBrowserDraft(id, value);
      if (generation !== cacheSession()) return;
      sessionStorage.setItem(state.key, JSON.stringify({ checkpoint: id }));
    } catch {
      if (generation !== cacheSession()) return;
      if (value.request.images?.some(attachmentBlob)) throw new SubmissionCheckpointError("Could not preserve the attached file. Free browser storage or remove the file and retry.");
      try { sessionStorage.setItem(state.key, JSON.stringify(value)); } catch { /* In-memory checkpoint remains usable. */ }
    }
  });
  void state.pending.catch(() => {});
}
// Await durability before a new POST, so a reload retains both bytes and retry ID.
export const checkpointNewChatSubmission = (assistant: boolean) => (assistant ? pinky : dispatch).pending;
onCacheSessionReset(() => {
  for (const state of [dispatch, pinky]) {
    state.restored = null;
    persist(state, null);
    state.checkpoint = undefined;
  }
});

export function useNewChatSubmission(assistant: boolean): [NewChatSubmission | null, Dispatch<SetStateAction<NewChatSubmission | null>>] {
  const state = assistant ? pinky : dispatch;
  const [value, set] = useActionState<NewChatSubmission | null>(state.key, () => state.restored);
  return [value, next => set(previous => {
    const result = typeof next === "function" ? next(previous) : next;
    if (!result) state.restored = null;
    persist(state, result);
    return result;
  })];
}
