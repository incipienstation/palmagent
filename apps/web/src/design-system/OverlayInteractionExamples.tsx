import { BackButton } from "@/design-system/patterns/BackButton";
import { useState } from "react";
import { Folder, RefreshCw } from "lucide-react";
import { Button, IconButton } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Example, Flag } from "./Example";
import { Feedback } from "./patterns/Feedback";

export function HeaderExample() {
  const [nested, setNested] = useState(false);
  const [long, setLong] = useState(true);
  const [updated, setUpdated] = useState(false);
  const folder = long ? "Mobile application design reviews" : "Reviews";
  function navigate(next: boolean) {
    setNested(next);
    setUpdated(false);
  }
  return <Example title="Overlay header" usage="Open a folder to try Back, Refresh and Close. These controls share the sheet surface. The title moves below them when space is tight."
    controls={<Flag label="Long folder name" value={long} change={setLong} />}
    code={`<Sheet>
  <SheetTrigger>Browse folders</SheetTrigger>
  <SheetContent>
    <SheetHeader>
      <SheetTitle actions={<CopyButton label="Copy path" size="icon-lg" value="Projects/Reviews" />}>
        ${folder}
      </SheetTitle>
      <SheetDescription>Projects / Reviews</SheetDescription>
    </SheetHeader>
  </SheetContent>
</Sheet>`}
    properties={{ leading: "Use Back for nested content.", children: "Keep a visible title.", actions: "Reserve space for a frequent action.", closeLabel: "Name the built-in Close button." }}>
    <Sheet onOpenChange={open => { if (open) navigate(false); }}>
      <SheetTrigger asChild><Button variant="outline">Browse folders</Button></SheetTrigger>
      <SheetContent className="max-w-lg">
        <SheetHeader>
          <SheetTitle
            leading={nested && <BackButton aria-label="Back to folders" onClick={() => navigate(false)} />}
            actions={<IconButton aria-label="Refresh folders" onClick={() => setUpdated(true)}><RefreshCw /></IconButton>}>
            {nested ? folder : "Folders"}
          </SheetTitle>
          <SheetDescription>{nested ? "Projects / Reviews" : "Projects"}</SheetDescription>
        </SheetHeader>
        <SheetBody className="grid gap-2">
          {updated && <Feedback state="success">Folders updated</Feedback>}
          {nested ? <Feedback state="notice">No subfolders</Feedback>
            : <Button variant="ghost" className="h-auto min-h-11 justify-start text-left whitespace-normal" onClick={() => navigate(true)}>
              <Folder />{folder}
            </Button>}
        </SheetBody>
      </SheetContent>
    </Sheet>
  </Example>;
}

export function MotionExample() {
  return <Example title="Overlay motion" usage="An edge sheet slides. A centered sheet or dialog fades and scales. Reduced motion removes both transitions."
    code={`<>
  <Sheet>
    <SheetTrigger>Open sheet</SheetTrigger>
    <SheetContent>
      <SheetHeader>
        <SheetTitle>Session details</SheetTitle>
        <SheetDescription>Review search results</SheetDescription>
      </SheetHeader>
    </SheetContent>
  </Sheet>
  <Dialog>
    <DialogTrigger>Open dialog</DialogTrigger>
    <DialogContent>
      <DialogTitle>Session details</DialogTitle>
      <DialogDescription>Review search results</DialogDescription>
    </DialogContent>
  </Dialog>
</>`}
    properties={{ direction: "An edge sheet follows its drag direction.", open: "Use the same open state throughout a resize." }}>
    <Sheet>
      <SheetTrigger asChild><Button variant="outline">Open sheet</Button></SheetTrigger>
      <SheetContent className="max-w-lg">
        <SheetHeader>
          <SheetTitle>Session details</SheetTitle>
          <SheetDescription>Review search results</SheetDescription>
        </SheetHeader>
        <SheetBody>Last updated today</SheetBody>
      </SheetContent>
    </Sheet>
    <Dialog>
      <DialogTrigger asChild><Button variant="outline">Open dialog</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Session details</DialogTitle>
          <DialogDescription>Review search results</DialogDescription>
        </DialogHeader>
      </DialogContent>
    </Dialog>
  </Example>;
}
