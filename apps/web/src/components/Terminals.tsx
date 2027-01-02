import { CopyableValue, DetailSection } from "@/shared/ui/patterns/Detail";
import { ActionMenu, OpenOverlayItem } from "@/shared/ui/patterns/ActionMenu";
import { Status, Feedback } from "@/shared/ui/patterns/Feedback";
import { ViewState } from "@/shared/ui/patterns/ViewState";
import { ItemContent } from "@/shared/ui/primitives/Item";
import { NavigationEntry } from "@/shared/ui/patterns/Navigation";
import { useAppNavigation } from "@/navigation-context";
import { duplicateLabels } from "../lib/duplicate-labels";
import { spaceLabel } from "../space-context";
import { compactActivityTime } from "../format";
import { NavigationPanel } from "@/shared/ui/patterns/NavigationPanel";
import { Pending } from "@/shared/ui/spinner";
import { onTerminalsChanged } from "../terminal-events";
import { TERMINAL_POLICY } from "@palmagent/shared/terminals";
import { useCallback, useEffect, useRef, useState } from "react";
import { Plus, Terminal as TerminalIcon, Trash2, Pencil, MoreHorizontal, Eye, Keyboard, Info } from "lucide-react";
import type { CreateTerminalRequest, TerminalCapabilities, TerminalSession } from "@palmagent/shared/terminals";
import { useTerminalOperations } from "../hooks/remote-operations";
import { useRepos } from "../hooks/useRepos";
import { Button, IconButton } from "@/shared/ui/button";
import { RenameDialog } from "./RenameDialog";
import { Alert } from "@/shared/ui/alert";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator } from "@/shared/ui/dropdown-menu";
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/shared/ui/dialog";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/shared/ui/select";
import { ConfirmDialog } from "@/shared/ui/patterns/ConfirmDialog";
import { AppBar } from "./AppShell";
import { SpaceSelectOptions } from "./SpaceSelectOptions";
import { TerminalScreen } from "./TerminalScreen";
import { ScrollArea } from "@/shared/ui/scroll-area";
import { EmptyState } from "./EmptyState";
import { useUpdateState } from "../update-state";

const terminalStateLabels = { starting: "Starting", running: "Running", closing: "Closing", exited: "Exited", lost: "Stopped" };

function shellStatus(terminal: TerminalSession) {
  switch (terminal.state) {
    case "starting": return terminal.startError ? "Shell could not start" : "Starting shell…";
    case "closing": return "Closing shell…";
    case "lost": return "Shell stopped unexpectedly";
    case "exited": return "Shell exited" + (terminal.exitCode !== undefined ? " · " + terminal.exitCode : "");
    case "running": return "Leaving this screen keeps the shell and its commands running.";
  }
}

export function TerminalsView({ taskId, repoId, onClose }: { taskId?: string; repoId?: string; onClose?: () => void }) {
  const navigation = useAppNavigation();
  const docked = !onClose && navigation?.desktopSidebar;
  const terminalOperations = useTerminalOperations();
  const { repos } = useRepos();
  const scope = "terminals:" + (taskId ?? repoId ?? "all");
  const [space, setSpace] = useUpdateState(scope + ":space", () => repoId ?? "");
  const [terminals, setTerminals] = useState<TerminalSession[]>([]);
  const [capabilities, setCapabilities] = useState<TerminalCapabilities>();
  const [selected, setSelected] = useUpdateState(scope + ":selected", "");
  const [busy, setBusy] = useState(false);
  const retryList = useRef<() => void>(() => {});
  const [loaded, setLoaded] = useState(false);
  const [creating, setCreating] = useState(false);
  const revision = useRef(0);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [details, setDetails] = useState(false);
  const [readOnlyTerminals, setReadOnlyTerminals] = useState<Set<string>>(() => new Set());
  const readOnly = readOnlyTerminals.has(selected);
  const setReadOnly = (value: boolean) => setReadOnlyTerminals(current => {
    const next = new Set(current);
    if (value) next.add(selected); else next.delete(selected);
    return next;
  });
  const [renameDraft, setRenameDraft] = useUpdateState<{ id: string; title: string } | null>(scope + ":renameDraft", null);
  const actionsButton = useRef<HTMLButtonElement>(null);
  const creationRequests = useRef(new Map<string, string>());
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    const currentGeneration = generation.current;
    const currentRevision = ++revision.current;
    const result = await terminalOperations.list(taskId ? { taskId } : space ? { repoId: space } : {});
    if (generation.current !== currentGeneration || revision.current !== currentRevision) return;
    setLoaded(true); setError("");
    setTerminals(result.terminals); setCapabilities(result.capabilities);
    setSelected(current => result.terminals.some(t => t.id === current) ? current : result.terminals.find(t => t.state === "running")?.id ?? result.terminals[0]?.id ?? "");
  }, [taskId, space]);
  useEffect(() => {
    let live = true;
    let pending = false, dirty = false;
    setLoaded(false); setError("");
    const load = () => {
      if (!live) return;
      if (pending || document.visibilityState === "hidden") { dirty = true; return; }
      dirty = false;
      pending = true;
      setError("");
      void refresh().catch(e => { if (live) setError(e.message); }).finally(() => { pending = false; if (dirty) load(); });
    };
    retryList.current = load;
    const off = onTerminalsChanged(load);
    const foreground = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", foreground);
    load();
    return () => { live = false; generation.current++; off(); document.removeEventListener("visibilitychange", foreground); };
  }, [refresh]);
  const active = terminals.find(t => t.id === selected);
  const now = Date.now();
  const terminalLabel = (t: TerminalSession) => t.state === "running" ? t.title : t.title + " · " + terminalStateLabels[t.state];
  const parts = duplicateLabels(terminals, t => t.id, terminalLabel,
    t => spaceLabel(t.repoId, repos), t => compactActivityTime(t.createdAt, { now }));
  const labels = new Map([...parts].map(([id, fields]) => [id, fields.join(" · ")]));
  const terminalName = (t: TerminalSession) => [terminalLabel(t), labels.get(t.id)].filter(Boolean).join(" · ");
  useEffect(() => {
    if (loaded && renameDraft && renameDraft.id !== selected) setRenameDraft(null);
  }, [loaded, selected, renameDraft, setRenameDraft]);
  const targetRepoId = space || active?.repoId;
  const target = taskId ? { taskId } : targetRepoId ? { repoId: targetRepoId } : undefined;
  const canCreate = loaded && !busy && !!capabilities?.available && !!target;
  const stopped = active?.state === "lost" || active?.state === "exited";
  const showCreate = loaded && (!active || stopped);
  async function act(operation: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true); setError("");
    try { await operation(); await refresh(); return true; }
    catch (e) { setError(e instanceof Error ? e.message : "Terminal action failed"); }
    finally { setBusy(false); }
  }
  const create = async (agent?: CreateTerminalRequest["agent"]) => {
    if (!canCreate || !target) return;
    setCreating(true);
    try {
      await act(async () => {
        const key = JSON.stringify([target, agent]);
        const requestId = creationRequests.current.get(key) ?? crypto.randomUUID();
        creationRequests.current.set(key, requestId);
        const currentGeneration = generation.current;
        const result = await terminalOperations.create({ target, requestId, agent, cols: 80, rows: 24 });
        creationRequests.current.delete(key);
        if (generation.current !== currentGeneration) return;
        // Publish the returned session and its selection together. An older
        // read must not remove it while the post-create refresh is in flight.
        revision.current++;
        setTerminals(current => [...current.filter(t => t.id !== result.terminal.id), result.terminal]);
        setSelected(result.terminal.id);
      });
    } finally { setCreating(false); }
  };
  const changeSpace = (value: string) => {
    setRenameDraft(null);
    setSpace(value === "__all__" ? "" : value);
    setSelected(""); setTerminals([]); setLoaded(false);
  };
  const spacePicker = !taskId && <Select value={space || "__all__"} onValueChange={changeSpace} disabled={busy}>
    <SelectTrigger aria-label="Terminal Space">
      <SelectValue placeholder="Choose a Space" />
    </SelectTrigger>
    <SelectContent><SelectGroup><SelectItem value="__all__">All Spaces</SelectItem><SpaceSelectOptions repos={repos} /></SelectGroup></SelectContent>
  </Select>;
  return <section className="flex h-full min-w-0 flex-1 flex-col bg-background" aria-label="Terminals">
    {!onClose && <NavigationPanel scrollKey={loaded ? "terminals:" + space : undefined} activeId={selected}>
      {terminals.map(t => <NavigationEntry key={t.id} current={selected === t.id}
        disabled={busy} onClick={() => setSelected(t.id)} title={t.title} aria-description={terminalStateLabels[t.state]}
        start={<TerminalIcon />} description={labels.get(t.id)}
        end={t.state !== "running" && <span className="text-xs text-muted-foreground">{terminalStateLabels[t.state]}</span>}>
        {t.title}
      </NavigationEntry>)}
      {!error && <ViewState compact pending={!loaded} loaded={loaded} label="Loading terminals" hasRows={!!terminals.length}
        empty={<Status>No terminals</Status>} />}
    </NavigationPanel>}
    <AppBar
      title={space && repos.get(space) ? `Terminals · ${repos.get(space)!.name}` : "Terminals"}
      back
      backLabel={onClose ? "Back to conversation" : "Back"}
      onBack={onClose}
      compactHeader
    >
        {docked ? <span className="min-w-0 flex-1 truncate px-3 text-sm">
          {active ? terminalName(active) : "Terminals"}
        </span> : <Select value={selected} onValueChange={setSelected} disabled={!terminals.length || busy}>
          <SelectTrigger variant="toolbar" className="flex-1" aria-label="Select terminal"
            aria-description={active && terminalName(active)}>
            <SelectValue placeholder={loaded ? "No terminal yet" : "Select terminal"}>
              {active && labels.has(active.id)
                ? <ItemContent label={active.title} description={labels.get(active.id)} labelLines={1} descriptionLines={1} />
                : undefined}
            </SelectValue>
          </SelectTrigger>
          <SelectContent className="max-w-[calc(100vw-1rem)]"><SelectGroup>
            {terminals.map(t => <SelectItem key={t.id} value={t.id} textValue={terminalName(t)} className="wrap-anywhere">
              {terminalLabel(t)}
              {labels.has(t.id) && <span className="block text-xs text-muted-foreground">{labels.get(t.id)}</span>}
            </SelectItem>)}
          </SelectGroup></SelectContent>
        </Select>}
        <IconButton aria-label="New terminal" pending={creating && !showCreate} disabled={!canCreate} onClick={() => void create()}><Plus /></IconButton>
        <DropdownMenu>
          <DropdownMenuTrigger asChild><IconButton ref={actionsButton} aria-label="Terminal actions" disabled={busy}><MoreHorizontal /></IconButton></DropdownMenuTrigger>
          <ActionMenu>
            <DropdownMenuGroup>
              <DropdownMenuItem disabled={!canCreate} onSelect={() => void create("claude")}><TerminalIcon />Start Claude Code</DropdownMenuItem>
              {active && <OpenOverlayItem onOpen={() => { setError(""); setRenameDraft({ id: active.id, title: active.title }); }}><Pencil />Rename terminal</OpenOverlayItem>}
              {active?.state === "running" && <DropdownMenuItem onSelect={() => setReadOnly(!readOnly)}>{readOnly ? <Keyboard /> : <Eye />}{readOnly ? "Enable input" : "View read-only"}</DropdownMenuItem>}
              <OpenOverlayItem onOpen={() => setDetails(true)}><Info />Terminal details</OpenOverlayItem>
            </DropdownMenuGroup>
            {active && ["starting", "running", "closing"].includes(active.state) && <>
              <DropdownMenuSeparator />
              <DropdownMenuGroup><OpenOverlayItem variant="destructive" onOpen={() => setConfirm(true)}><Trash2 />Terminate terminal</OpenOverlayItem></DropdownMenuGroup>
            </>}
          </ActionMenu>
        </DropdownMenu>
    </AppBar>
    <div className="flex shrink-0 flex-col gap-2 px-3">
      {busy && !creating && <p role="status" className="text-xs text-muted-foreground"><Pending>Updating terminal…</Pending></p>}
      {error && !renameDraft && <Feedback state="error">{error}</Feedback>}
      {active?.state === "starting" && active.startError && capabilities?.available && <Feedback state="error">{active.startError}</Feedback>}
      {capabilities && !capabilities.available && <Alert>{capabilities.reason ?? "Terminals are unavailable on this platform."}</Alert>}
    </div>
    {active?.state === "running" ? <TerminalScreen key={active.id} id={active.id} initialCwd={active.initialCwd} readOnly={readOnly} onEnableInput={() => setReadOnly(false)} />
      : <ScrollArea className="flex-1" viewportProps={{ className: "grid content-center-safe" }}>
        <EmptyState icon={TerminalIcon}
          pending={(!loaded && !error) || active?.state === "closing" || (active?.state === "starting" && !active.startError)}
          action={!loaded && error ? { label: "Retry terminals", onClick: () => retryList.current() } : undefined}
          title={active ? shellStatus(active) : !loaded ? error ? "Could not load terminals." : "Loading terminals…" : "Open a terminal"}
          subtitle={stopped ? active?.startError ?? "Open a new terminal to continue." : !active && loaded ? target ? "Terminals keep running when you leave this screen." : "Choose a Space to get started." : undefined}
        >
          {showCreate && <>
            {!target && <Select value={space} onValueChange={changeSpace} disabled={busy || !capabilities?.available}>
              <SelectTrigger aria-label="Terminal Space"><SelectValue placeholder="Choose a Space" /></SelectTrigger>
              <SelectContent><SelectGroup><SpaceSelectOptions repos={repos} /></SelectGroup></SelectContent>
            </Select>}
            <Button disabled={!canCreate} onClick={() => void create()}>
              {creating ? <Pending>Opening terminal…</Pending> : <><Plus data-icon="inline-start" />{stopped ? "Open new terminal" : "Open terminal"}</>}
            </Button>
          </>}
        </EmptyState>
      </ScrollArea>}
    {active && renameDraft?.id === active.id && <RenameDialog initialTitle={active.title} entity="Terminal" title={renameDraft.title}
      onChange={title => setRenameDraft({ id: renameDraft.id, title })}
      valid={!!renameDraft.title.trim() && renameDraft.title.trim() !== active.title}
      maxLength={TERMINAL_POLICY.maxTitleLength} busy={busy} error={error}
      onSave={async () => {
        if (await act(() => terminalOperations.rename(renameDraft.id, renameDraft.title.trim()))) setRenameDraft(null);
      }}
      onCancel={() => { setRenameDraft(null); setError(""); }}
      returnFocus={actionsButton} />}
    <Dialog open={details} onOpenChange={setDetails}>
      <DialogContent returnFocus={actionsButton}><DialogHeader><DialogTitle>Terminal details</DialogTitle>
        <DialogDescription>{active ? shellStatus(active) : "No terminal selected."}</DialogDescription></DialogHeader>
        <DialogBody contentClassName="flex flex-col gap-3">
          {spacePicker}
          {active && <>
            <DetailSection title="Started in">
              <CopyableValue value={active.initialCwd} label="Copy working directory" />
            </DetailSection>
            {active.state === "running" && <DetailSection title="Attach from host">
              <CopyableValue value={"palmagent terminal attach " + active.id} label="Copy attach command" />
            </DetailSection>}
          </>}
        </DialogBody>
      </DialogContent>
    </Dialog>
    <ConfirmDialog open={confirm} onOpenChange={setConfirm}
      returnFocus={actionsButton}
      title="Terminate this terminal?"
      description="This ends the shell and its child processes. To leave them running, return to the conversation instead."
      cancel="Keep running" confirm="Terminate"
      destructive onConfirm={() => { setConfirm(false); if (active) void act(() => terminalOperations.terminate(active.id)); }} />
  </section>;
}
