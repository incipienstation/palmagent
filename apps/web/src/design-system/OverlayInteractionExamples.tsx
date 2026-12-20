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
    code={'<SheetHeader>\n  <SheetTitle leading={back} actions={refresh}>{name}</SheetTitle>\n  <SheetDescription>{path}</SheetDescription>\n</SheetHeader>'}
    properties={{ leading: "Back moves up one level.", title: "Keep the native dialog or sheet title.", actions: "Reserve space for a frequent action.", close: "SheetTitle supplies Close automatically. Use closeLabel to name its destination." }}>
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
  return <Example title="Overlay motion" usage="Compare opening and closing both surfaces. Resize the window to see how a sheet moves on a phone and a desktop."
    code={'<SheetContent>{children}</SheetContent>\n<DialogContent>{children}</DialogContent>'}
    properties={{ reveal: "Dialogs, menus and centered sheets use a short fade and scale.", panel: "Edge sheets slide with the backdrop and follow a drag directly.", "Reduced motion": "The device setting removes both enter and exit animations." }}>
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
