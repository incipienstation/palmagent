import { useRef, useState } from "react";
import { CopyableValue, DetailSection } from "@/shared/ui/patterns/Detail";
import { Text } from "@/shared/ui/primitives/layout";
import type { Repo } from "@palmagent/shared";
import { MoreHorizontal, Settings, Terminal, Trash2 } from "lucide-react";
import { navigate } from "@/router";
import { navigationHash } from "@/navigation";
import { removeRepo, useRepoMutations } from "@/repo-mutations";
import { Separator } from "@/shared/ui/separator";
import { SettingsAction, SettingsCard } from "@/components/SettingsLayout";
import { SpaceSettingsEditor } from "@/components/SpaceSettingsEditor";
import { RemoveSpaceDialog } from "@/components/RemoveSpaceDialog";
import { Pending } from "@/shared/ui/spinner";
import { spacePath } from "@/space-context";
import { IconButton } from "@/shared/ui/button";
import { Drawer, DrawerBody, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle, DrawerTrigger } from "@/shared/ui/drawer";

export function SpaceDetails({ repo }: { repo: Repo }) {
  const [open, setOpen] = useState(false);
  const close = useRef<HTMLButtonElement>(null);
  const removeButton = useRef<HTMLButtonElement>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const removing = useRepoMutations().removing.has(repo.id);
  async function remove() {
    const removed = await removeRepo(repo);
    if (removed && navigationHash() === "#" + spacePath(repo.id)) navigate("/spaces", { replace: true });
  }
  return <Drawer open={open} onOpenChange={setOpen}>
    <DrawerTrigger asChild><IconButton aria-label="Space details"><MoreHorizontal /></IconButton></DrawerTrigger>
    <DrawerContent onOpenAutoFocus={event => { event.preventDefault(); close.current?.focus(); }}>
      <DrawerHeader><DrawerTitle closeRef={close} closeLabel="Close Space details" className="min-w-0 wrap-anywhere">{repo.name}</DrawerTitle>
        <DrawerDescription className="sr-only">Space information and tools.</DrawerDescription>
      </DrawerHeader>
      <DrawerBody className="flex flex-col gap-4">
        <DetailSection title="Connected folder">
          <CopyableValue value={repo.path} label="Copy folder path" />
          {repo.vcs !== "none" && <Text variant="note" tone="muted">Includes tasks in all worktrees.</Text>}
        </DetailSection>
        <SettingsCard>
          <SettingsAction icon={Terminal} onClick={() => { setOpen(false); navigate("/terminals/repo/" + encodeURIComponent(repo.id)); }}>Terminals</SettingsAction>
          <Separator />
          <SpaceSettingsEditor repo={repo}><SettingsAction icon={Settings}>Space settings</SettingsAction></SpaceSettingsEditor>
        </SettingsCard>
        <SettingsCard>
          <SettingsAction ref={removeButton} icon={Trash2} showChevron={false} className="text-destructive" disabled={removing} onClick={() => setConfirmRemove(true)}>
            {removing ? <Pending>Removing Space…</Pending> : "Remove Space"}
          </SettingsAction>
        </SettingsCard>
      </DrawerBody>
      {confirmRemove && <RemoveSpaceDialog repo={repo} onClose={() => setConfirmRemove(false)}
        onConfirm={() => void remove()} returnFocus={() => removeButton.current?.disabled ? close.current : removeButton.current} />}
    </DrawerContent>
  </Drawer>;
}
