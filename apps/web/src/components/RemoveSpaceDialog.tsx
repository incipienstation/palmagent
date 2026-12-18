import type { Repo } from "@palmagent/shared";
import { ConfirmDialog } from "@/design-system/patterns/ConfirmDialog";

export function RemoveSpaceDialog({ repo, onClose, onConfirm, returnFocus }: {
  repo: Repo;
  onClose: () => void;
  onConfirm: () => void;
  returnFocus: () => HTMLButtonElement | null;
}) {
  return (
    <ConfirmDialog open onOpenChange={open => { if (!open) onClose(); }}
      returnFocus={returnFocus}
      title={<>Remove {repo.name} from Spaces?</>}
      description="Its archived task history and routines will be deleted. The folder will stay on disk."
      cancel="Keep Space" confirm="Remove Space"
      destructive onConfirm={onConfirm} />
  );
}
