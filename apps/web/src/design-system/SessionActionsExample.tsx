import { useRef, useState } from "react";
import { MoreHorizontal, Pencil, Pin } from "lucide-react";
import { RenameDialog } from "@/components/RenameDialog";
import { IconButton } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ActionMenu, OpenOverlayItem } from "@/design-system/patterns/ActionMenu";

export function SessionActionsExample() {
  const trigger = useRef<HTMLButtonElement>(null);
  const [title, rename] = useState("Review mobile layout");
  const [pinned, pin] = useState(false);
  const [draft, edit] = useState<string | null>(null);
  return <>
    <div className="flex items-center gap-2">
      {pinned && <Pin aria-label="Pinned" className="size-4 shrink-0" />}
      <span className="min-w-0 flex-1 truncate">{title}</span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><IconButton ref={trigger} aria-label="Session actions"><MoreHorizontal /></IconButton></DropdownMenuTrigger>
        <ActionMenu>
          <DropdownMenuGroup>
            <DropdownMenuItem onSelect={() => pin(!pinned)}><Pin />{pinned ? "Unpin" : "Pin"}</DropdownMenuItem>
            <OpenOverlayItem onOpen={() => edit(title)}><Pencil />Rename</OpenOverlayItem>
          </DropdownMenuGroup>
        </ActionMenu>
      </DropdownMenu>
    </div>
    {draft !== null && <RenameDialog entity="Session" initialTitle={title} title={draft} onChange={edit}
      valid={!!draft.trim() && title !== draft.trim()} onSave={() => { rename(draft.trim()); edit(null); }}
      onCancel={() => edit(null)} returnFocus={trigger} />}
  </>;
}
