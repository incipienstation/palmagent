import { useCallback, type ClipboardEvent } from "react";
import { INPUT_IMAGE_POLICY, type InputAttachment } from "@palmagent/shared";
import { useActionState } from "@/action-state";
import { beginBrowserWork } from "@/update-state";
import { attachmentsWireSize, fileToAttachment, imageFilesFromClipboard, MAX_ATTACHMENTS } from "@/images";

// Shared image-attachment state for a compose box: paste handler (the main
// path — screenshots land on the clipboard), file picker fallback, previews.
export function useImageAttachments(onError: (msg: string) => void, key = `images:${location.hash}`) {
  const [images, setImages] = useActionState<InputAttachment[]>(key, []);
  const [preparing, setPreparing] = useActionState(`${key}:preparing`, false);

  const addFiles = useCallback(
    async (files: File[]) => {
      const finish = beginBrowserWork();
      setPreparing(true);
      try {
        const prepared: InputAttachment[] = [];
        for (const f of files) prepared.push(await fileToAttachment(f));
        setImages((cur) => {
          const next = [...cur, ...prepared];
          if (next.length > MAX_ATTACHMENTS) {
            onError(`Up to ${MAX_ATTACHMENTS} attachments per message.`);
            return cur;
          }
          if (attachmentsWireSize(next) > INPUT_IMAGE_POLICY.maxWireBytes - 100_000) {
            onError("Attachments exceed the upload limit. Remove an attachment or choose a smaller file, then retry.");
            return cur;
          }
          return next;
        });
      } catch (e) {
        onError(e instanceof Error ? e.message : String(e));
      } finally {
        setPreparing(false);
        finish();
      }
    },
    [onError, setImages, setPreparing],
  );

  // Attach pasted images; plain text pastes fall through untouched.
  const onPaste = useCallback(
    (e: ClipboardEvent<HTMLElement>) => {
      const files = imageFilesFromClipboard(e.clipboardData);
      if (files.length) {
        e.preventDefault();
        void addFiles(files);
      }
    },
    [addFiles],
  );

  const remove = useCallback((i: number) => setImages((cur) => cur.filter((_, j) => j !== i)), [setImages]);
  const clear = useCallback(() => setImages([]), [setImages]);

  return { images, preparing, addFiles, onPaste, remove, clear, setImages };
}
