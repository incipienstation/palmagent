import { useEffect, useState } from "react";
import { isClosedTaskStatus, isPinkyHome, taskTitle } from "@palmagent/shared";
import { MessagesSquare } from "lucide-react";
import { useNewChat } from "../hooks/useNewChat";
import { usePinkyHome, usePinkyThreads } from "../hooks/remote-operations";
import { navigate } from "../router";
import { AppBar, AppShell } from "./AppShell";
import { NavigationEntry } from "./NavigationSection";
import { Alert } from "./ui/alert";
import { Button, IconButton } from "./ui/button";
import { Pending } from "./ui/spinner";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "./ui/sheet";

export function PinkyHome() {
  const threads = usePinkyThreads(true);
  const existing = threads.isFetchedAfterMount ? threads.data?.find(t => isPinkyHome(t.taskId) && !isClosedTaskStatus(t.status)) : undefined;
  const setup = useNewChat(!existing, undefined, undefined, true);
  const settings = setup.pinkySettings;
  const opening = usePinkyHome(settings, threads.isFetchedAfterMount && threads.isSuccess && !existing);
  const id = existing?.taskId ?? opening.data?.taskId;
  useEffect(() => {
    if (id && location.hash === "#/pinky") navigate("/pinky/" + encodeURIComponent(id), { replace: true, preserveLayers: true });
  }, [id]);
  return <AppShell><AppBar title="Pinky" /><div className="flex flex-1 flex-col items-center justify-center gap-3 px-4">
    {threads.isError || opening.isError ? <><Alert variant="destructive">Couldn’t open the conversation.</Alert>
      <Button variant="outline" onClick={() => void (threads.isError ? threads.refetch() : opening.refetch())}>Try again</Button></>
      : threads.isFetchedAfterMount && threads.isSuccess && !existing && !settings ? <>{setup.workspace}{setup.notices}</> : <Pending>Opening chat…</Pending>}
  </div></AppShell>;
}

export function PinkyThreads({ current }: { current: string }) {
  const [open, setOpen] = useState(false);
  const go = (path: string) => { setOpen(false); navigate(path); };
  return <Sheet open={open} onOpenChange={setOpen}>
    <SheetTrigger asChild><IconButton aria-label="Pinky threads" title="Pinky threads"><MessagesSquare /></IconButton></SheetTrigger>
    <SheetContent><SheetHeader><SheetTitle>Pinky threads</SheetTitle></SheetHeader><SheetBody>
      {open && <PinkyThreadList current={current} onNavigate={go} />}
    </SheetBody></SheetContent>
  </Sheet>;
}

export function PinkyThreadList({ current, onNavigate }: { current?: string; onNavigate(path: string): void }) {
  const threads = usePinkyThreads(true);
  return <>
    <NavigationEntry current={!!current && isPinkyHome(current)} onClick={() => onNavigate("/pinky")}>Main chat</NavigationEntry>
    {threads.isError && <Button variant="outline" onClick={() => void threads.refetch()}>Retry loading threads</Button>}
    {threads.isPending && <Pending>Loading threads…</Pending>}
    {threads.data?.filter(t => !isPinkyHome(t.taskId) || isClosedTaskStatus(t.status))
      .sort((a, b) => b.lastActivityAt - a.lastActivityAt).map(t =>
      <NavigationEntry key={t.taskId} current={current === t.taskId} onClick={() => onNavigate("/pinky/" + encodeURIComponent(t.taskId))}>
        <span className="truncate">{taskTitle(t)}</span>
      </NavigationEntry>)}
  </>;
}
