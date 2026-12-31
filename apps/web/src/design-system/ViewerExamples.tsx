import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight, MoreHorizontal, Pencil, Pin } from "lucide-react";
import { RenameDialog } from "@/components/RenameDialog";
import { Button, IconButton } from "@/components/ui/button";
import { Dialog, DialogTrigger } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { downloadBlob } from "@/download-blob";
import { Choice, Example, Flag } from "./Example";
import { ActionMenu, OpenOverlayItem } from "./patterns/ActionMenu";
import { ContentViewer, ViewerControls, ViewerHeader } from "./patterns/ContentViewer";
import { Description, DescriptionList } from "./patterns/DescriptionList";
import { CopyableValue, DetailRows, DetailSection } from "./patterns/Detail";
import { Disclosure, DisclosureContent, DisclosureTrigger } from "./patterns/Disclosure";
import { CopyButton, DownloadButton } from "./patterns/TransferActions";

const notes = ["Review mobile layout", "Verify focus after closing", "Publish release notes"];
const text = notes.join("\n");
const save = () => downloadBlob(new Blob([text], { type: "text/plain" }), "review.txt");

export function ViewerExample({ header = false }: { header?: boolean }) {
  const [variant, change] = useState<"page" | "media">("media");
  const [long, toggle] = useState(header);
  const title = long ? "Workspace · Accessibility and keyboard navigation review notes.txt" : "Review notes";
  return <Example title={header ? "Viewer header" : "Content viewer"}
    usage={header ? "Keep the full file name accessible while the title yields space to the actions and Close." :
      "Open the notes, resize the window and close with Escape. Focus returns to the same preview."}
    controls={<><Choice label="Layout" options={["page", "media"]} value={variant} change={change} />
      <Flag label="Long title" value={long} change={toggle} /></>}
    code={'<ContentViewer variant="media">\n  <ViewerHeader title={title} actions={actions} />\n  {content}\n</ContentViewer>'}
    properties={{ variant: "Use page for reading, media for a framed desktop view or file for file details.", title: "Names the dialog.", file: "Keep the filename visible when a long path competes with controls.", actions: "Place compact controls before the built-in Close button." }}>
    <Dialog>
      <DialogTrigger asChild><Button variant="outline">Open notes</Button></DialogTrigger>
      <ContentViewer variant={variant}>
        <ViewerHeader title={title} actions={<>
          <DownloadButton label="Download notes" size="icon-lg" download={save} />
          <CopyButton label="Copy notes" size="icon-lg" value={text} />
        </>} />
        <ol className="native-scrollbar mx-auto min-h-0 w-full max-w-xl list-inside list-decimal space-y-3 overflow-auto overscroll-contain p-4">
          {notes.map(note => <li key={note}>{note}</li>)}
        </ol>
      </ContentViewer>
    </Dialog>
  </Example>;
}

export function ControlsExample() {
  const [index, change] = useState(0);
  return <Example title="Viewer controls" usage="Move between items while the controls stay in place. The count announces the current position."
    code={'<ViewerControls label="Pages">{previous}{count}{next}</ViewerControls>'}
    properties={{ label: "Names the related controls.", children: "Use buttons with accessible names and a live count." }}>
    <p className="py-6 text-center">{notes[index]}</p>
    <ViewerControls label="Pages">
      <IconButton aria-label="Previous page" onClick={() => change((index + notes.length - 1) % notes.length)}><ChevronLeft /></IconButton>
      <span aria-live="polite" className="text-sm tabular-nums">{index + 1} / {notes.length}</span>
      <IconButton aria-label="Next page" onClick={() => change((index + 1) % notes.length)}><ChevronRight /></IconButton>
    </ViewerControls>
  </Example>;
}

export function MenuExample() {
  const trigger = useRef<HTMLButtonElement>(null);
  const [title, rename] = useState(notes[0]);
  const [pinned, pin] = useState(false);
  const [draft, edit] = useState<string | null>(null);
  return <Example title="Action menu" usage="Pin the session directly or rename it in an editor. Close the editor to return to the actions button."
    code={'<ActionMenu>\n  <DropdownMenuItem onSelect={pin}>Pin</DropdownMenuItem>\n  <OpenOverlayItem onOpen={edit}>Rename</OpenOverlayItem>\n</ActionMenu>'}
    properties={{ onOpen: "Open a sibling overlay on selection.", returnFocus: "Give the editor a ref to the persistent trigger." }}>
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
  </Example>;
}

export function CopyExample() {
  return <Example title="Copy button" usage="Copy the notes or select them manually if clipboard access is unavailable."
    code={'<CopyButton label="Copy notes" value={notes} />'}
    properties={{ value: "Plain text to copy.", copiedLabel: "Brief success label.", failure: "Explain the manual alternative." }}>
    <pre className="text-sm whitespace-pre-wrap select-text">{text}</pre>
    <CopyButton label="Copy notes" value={text} />
  </Example>;
}

export function DownloadExample() {
  const [fail, simulate] = useState(false);
  return <Example title="Download button" usage="Download the local example. Turn on the failure to check recovery, then turn it off and try again."
    controls={<Flag label="Simulate failure" value={fail} change={simulate} />}
    code={'<DownloadButton label="Download notes" download={save} />'}
    properties={{ download: "Pass the cancellation signal through to the request.", failure: "Use a safe explanation when a download fails." }}>
    <DownloadButton label="Download notes" download={async signal => {
      await new Promise(resolve => setTimeout(resolve, 700));
      signal.throwIfAborted();
      if (fail) throw new Error();
      save();
    }} />
  </Example>;
}

export function MetadataExample() {
  const [layout, change] = useState<"rows" | "stacked" | "metrics">("rows");
  return <Example title="Description list" usage="Review names and values together. Version strings and paths wrap inside the available width."
    controls={<Choice label="Layout" value={layout} change={change} options={["rows", "stacked", "metrics"]} />}
    code={'<DescriptionList>\n  <Description label="Branch">{branch}</Description>\n</DescriptionList>'}
    properties={{ layout: "Align rows, stack long values or compare numeric metrics.", valueLabel: "Give an unavailable metric a meaningful name." }}>
    <DescriptionList layout={layout}>
      {layout === "metrics" ? <>
        <Description label="Input tokens">12,480</Description>
        <Description label="Output tokens">2,591</Description>
      </> : <>
        <Description label="Directory">projects/sample-app/mobile/components/release-notes</Description>
        <Description label="Branch">review/navigation</Description>
        <Description label="Permission">Read-only</Description>
      </>}
    </DescriptionList>
  </Example>;
}

export function DisclosureExample() {
  return <Example title="Disclosure" usage="Expand a row to inspect its result. Each request keeps its own expansion state."
    code={'<DetailSection title="Recent work">\n  <DetailRows>{rows}</DetailRows>\n</DetailSection>'}
    properties={{ row: "Make the whole row a target and align its chevron at the end.", open: "Pair with onOpenChange to control expansion.", asChild: "Use an existing row button as the trigger.", animate: "Enable a short height transition for trace content." }}>
    <DetailSection title="Recent work">
      <DetailRows>{notes.map(note => <li key={note}>
        <Disclosure>
          <DisclosureTrigger row>{note}</DisclosureTrigger>
          <DisclosureContent className="pb-3">
            <DescriptionList>
              <Description label="Last run">Completed</Description>
              <Description label="Duration">12 seconds</Description>
            </DescriptionList>
          </DisclosureContent>
        </Disclosure>
      </li>)}</DetailRows>
    </DetailSection>
    <DetailSection title="Connected folder">
      <CopyableValue value="projects/sample-app/mobile/components/release-notes" label="Copy folder path" />
    </DetailSection>
  </Example>;
}
