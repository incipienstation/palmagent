import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { SessionActionsExample } from "./SessionActionsExample";
import sessionActionsSource from "./SessionActionsExample?raw";
import { Button, IconButton } from "@/shared/ui/button";
import { Dialog, DialogTrigger } from "@/shared/ui/dialog";
import { downloadBlob } from "@/download-blob";
import { useChoice, useFlag } from "./Preview";
import { Choice, Example, Flag } from "./Example";
import { ContentViewer, ViewerControls, ViewerHeader } from "@/shared/ui/patterns/ContentViewer";
import { Description, DescriptionList } from "@/shared/ui/patterns/DescriptionList";
import { CopyableValue, DetailRows, DetailSection } from "@/shared/ui/patterns/Detail";
import { Disclosure, DisclosureContent, DisclosureTrigger } from "@/shared/ui/disclosure";
import { CopyButton, DownloadButton } from "@/shared/ui/patterns/TransferActions";

const notes = ["Review mobile layout", "Verify focus after closing", "Publish release notes"];
const text = notes.join("\n");
const save = () => downloadBlob(new Blob([text], { type: "text/plain" }), "review.txt");

export function ViewerExample({ header = false }: { header?: boolean }) {
  const [variant, change] = useChoice("layout", ["media", "page"] as const);
  const [long, toggle] = useFlag("longTitle");
  const title = long ? "Workspace/Reviews/Accessibility and keyboard navigation review notes.txt" : "Review notes";
  return <Example title={header ? "Viewer header" : "Content viewer"}
    usage={header ? "Keep the full file name accessible while the title yields space to the actions and Close." :
      "Open the notes, resize the window and close with Escape. Focus returns to the same preview."}
    controls={<><Choice label="Layout" options={["page", "media"]} value={variant} change={change} />
      <Flag label="Long title" value={long} change={toggle} /></>}
    code={`<Dialog>
  <DialogTrigger>Open notes</DialogTrigger>
  <ContentViewer variant="${variant}">
    ${header ? `<ViewerHeader file title="${title}"
      actions={<CopyButton label="Copy notes" value="${notes[0]}" size="icon-lg" />} />` : `<ViewerHeader title="${title}" />`}
    <p>${notes[0]}</p>
  </ContentViewer>
</Dialog>`}
    properties={header
      ? { title: "Names the viewer.", file: "Keep the filename visible when space is tight.", actions: "Place compact controls before Close.", closeLabel: "Name the dismiss action." }
      : { variant: "Use page for reading, media for a framed desktop view or file for file details.", children: "Place the viewer header before the scrollable content." }}>
    <Dialog>
      <DialogTrigger asChild><Button variant="outline">Open notes</Button></DialogTrigger>
      <ContentViewer variant={variant}>
        <ViewerHeader title={title} file={header} actions={<>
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
  return <Example title="Action menu" usage="Pin the session directly or rename it in an editor. Close the editor to return to the actions button."
    code={sessionActionsSource.trim()}
    properties={{ onSelect: "Run a command from DropdownMenuItem.", onOpen: "OpenOverlayItem hands focus to a sibling editor.", returnFocus: "Give the editor a ref to the persistent trigger." }}>
    <SessionActionsExample />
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
    code={`<DescriptionList layout="${layout}">
  <Description label="Branch">{branch}</Description>
</DescriptionList>`}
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
    code={`<Disclosure>
  <DisclosureTrigger row>Run history</DisclosureTrigger>
  <DisclosureContent>Completed in 12 seconds</DisclosureContent>
</Disclosure>`}
    properties={{ row: "Make the whole trigger a target.", open: "Pair with onOpenChange to control expansion.", asChild: "Use an existing row button as the trigger.", animate: "Enable a short height transition on the content." }}>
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
