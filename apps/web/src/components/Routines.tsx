import { NavigationEntry, NavigationLabel } from "./NavigationSection";
import { duplicateLabels } from "../lib/duplicate-labels";
import { spaceLabel } from "../space-context";
import { useAppNavigation } from "./AppNavigation";
import { NavigationPanel } from "./DesktopNavigation";
import { Pending } from "@/components/ui/spinner";
import { AGENT_NAMES, ROUTINE_POLICY, routineRunReason } from "@palmagent/shared";
import { useQuery } from "@tanstack/react-query";
import { useRepos } from "../hooks/useRepos";
import { useRoutines } from "../hooks/useRoutines";
import { useActionState } from "../action-state";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { AgentKind, Permission, Routine, RoutinePreset, RoutineRun } from "@palmagent/shared";
import { CalendarClock, CalendarDays, Clock, Folder, List, Pause, SlidersHorizontal, Terminal, MoreHorizontal, Play, Plus, Square, Trash2, X } from "lucide-react";

import { cn } from "@/lib/utils";
import { FieldDescription } from "@/components/ui/field";
import { Alert } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { ScrollArea } from "./ui/scroll-area";
import { Button, IconButton } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { SettingsAction, SettingsCard, SettingsDetail, SettingsField, SettingsGroup, SettingsLabel, SettingsSelectRow } from "./SettingsLayout";
import { Sheet, SheetTrigger } from "./ui/sheet";
import { SelectItem } from "./ui/select";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ApiError, DEFAULT_OPTION, DEFAULT_PERMISSION } from "../api";
import { routineRunsQueryOptions } from "../client-queries";
import { modelSelection, useAgentCatalog } from "../model-catalog";
import { useDraft, clearDraft, usePersistedMapEntry } from "../hooks/useDraft";
import { navigate } from "../router";
import { AppBar, AppShell } from "./AppShell";
import { SpaceSelectOptions } from "./SpaceSelectOptions";
import { EmptyState } from "./EmptyState";
import { AgentSettingsSheetContent, permissionLabel, selectablePermission } from "./AgentSettings";

// Routines: recurring agent tasks or scripts, with shared cadence and history.

const PRESETS: RoutinePreset[] = ["hourly", "daily", "weekly", "weekdays", "manual", "custom"];
const PRESET_LABEL: Record<RoutinePreset, string> = {
  hourly: "Hourly", daily: "Daily", weekly: "Weekly", weekdays: "Weekdays", manual: "Manual", custom: "Custom",
};
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const hhmm = (h: number) => `${String(h).padStart(2, "0")}:00`;
const RUN_LABEL: Record<RoutineRun["status"], string> = {
  fired: "Ran on schedule", manual: "Ran (manual)", skipped: "Skipped",
  running: "Script running", succeeded: "Script succeeded", failed: "Failed", interrupted: "Interrupted",
};

// Friendly one-line cadence for a routine row. Custom routines show their raw
// cron; preset routines read the hour/dow back out of the compiled cron.
function scheduleLabel(r: Routine): string {
  const f = r.schedule.split(/\s+/);
  const h = Number(f[1]);
  const time = Number.isInteger(h) ? hhmm(h) : r.schedule;
  switch (r.preset) {
    case "manual": return "Manual";
    case "hourly": return "Hourly";
    case "custom": return r.schedule;
    case "daily": return `Daily at ${time}`;
    case "weekdays": return `Weekdays at ${time}`;
    case "weekly": return `Weekly on ${DOW[Number(f[4])] ?? "?"} at ${time}`;
  }
}

function errMsg(e: unknown): string {
  return e instanceof ApiError || e instanceof Error ? e.message : String(e);
}

// Absolute wall-clock label for last-run (and, on faraway dates, next-run).
function fmtTime(ms?: number): string {
  if (!ms) return "—";
  const d = new Date(ms);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const hm = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return sameDay ? hm : `${d.toLocaleDateString([], { month: "short", day: "numeric" })} ${hm}`;
}

// Humanized "next: in 3h" for the schedule line. Falls back to the absolute
// time once it's more than a day out (where "in 30h" reads worse than a date).
function fmtNext(ms?: number): string {
  if (!ms) return "—";
  const diff = ms - Date.now();
  if (diff <= 0) return "Due now";
  const mins = Math.round(diff / 60_000);
  if (mins < 1) return "Next in <1m";
  if (mins < 60) return `Next in ${mins}m`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `Next in ${hrs}h`;
  return `Next ${fmtTime(ms)}`;
}

function routineTitle(r: Routine) {
  return r.title?.trim() || (r.script?.command ?? r.prompt).trim().split("\n")[0];
}

function RoutineRow({ r, detail, initiallyExpanded, action, saving, stale, onToggle, onRun, onStop, onDelete }: {
  r: Routine;
  detail?: string;
  initiallyExpanded: boolean;
  action?: "run" | "stop" | "delete";
  saving: boolean;
  stale: boolean;
  onToggle: () => void;
  onRun: () => void;
  onStop: () => void;
  onDelete: () => void;
}) {
  const busy = !!action;
  const [showHistory, setShowHistory] = useState(initiallyExpanded);
  const runKind = r.kind === "script" ? "script" : "agent";
  const historyQuery = useQuery({ ...routineRunsQueryOptions(r.id, runKind), enabled: showHistory });
  const history = historyQuery.data ?? null;
  const historyLoading = historyQuery.isFetching;
  const [lastHistoryError, setLastHistoryError] = useState("");
  useEffect(() => {
    if (historyQuery.error) setLastHistoryError(errMsg(historyQuery.error));
    else if (historyQuery.isSuccess && !historyQuery.isFetching) setLastHistoryError("");
  }, [historyQuery.error, historyQuery.isSuccess, historyQuery.isFetching]);
  const historyError = historyQuery.error ? errMsg(historyQuery.error) : historyLoading ? lastHistoryError : "";
  const loadHistory = () => historyQuery.refetch();
  const content = r.script?.command ?? r.prompt;
  const title = routineTitle(r);
  const name = detail ? title + " · " + detail : title;
  const schedule = scheduleLabel(r);
  const blocked = busy || saving || stale;

  return (
    <Collapsible asChild open={showHistory} onOpenChange={setShowHistory}>
      <li>
        <div className="flex items-center gap-1">
          <CollapsibleTrigger asChild>
            <SettingsAction icon={r.kind === "script" ? Terminal : CalendarClock}
              className="min-h-14 min-w-0 flex-1 gap-2"
              id={`routine-row-${r.id}`} aria-describedby={`schedule-${r.id}`} aria-label={`Details and history for ${name}`}>
              <span className="line-clamp-2">{title}</span>
              <span id={`schedule-${r.id}`} className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                {detail && <span className="wrap-anywhere">{detail}</span>}
                {!detail?.split(" · ").includes(schedule) && <span className={cn(r.preset === "custom" && "font-mono")}>{schedule}</span>}
                {r.enabled && r.preset !== "manual" && r.nextRunAt && <span>{fmtNext(r.nextRunAt)}</span>}
              </span>
            </SettingsAction>
          </CollapsibleTrigger>
          <Switch checked={r.enabled} aria-busy={saving} onCheckedChange={onToggle} disabled={busy || stale}
            aria-label={`Enabled for ${name}`} />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton aria-label={`Actions for ${name}`}><MoreHorizontal /></IconButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuGroup>
                <DropdownMenuItem disabled={blocked} onSelect={onRun}><Play />Run now</DropdownMenuItem>
                {r.kind === "script" && <DropdownMenuItem disabled={blocked} onSelect={onStop}><Square />Stop script</DropdownMenuItem>}
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <DropdownMenuItem
                      variant="destructive"
                      aria-label="Delete routine"
                      // Keep the menu's close-on-select from racing the dialog open.
                      onSelect={(e) => e.preventDefault()}
                    >
                      <Trash2 /> Delete routine
                    </DropdownMenuItem>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Delete this routine?</AlertDialogTitle>
                      <AlertDialogDescription>
                        It will stop firing on its schedule. Tasks it already created stay in your
                        inbox. Script files stay on disk. This can't be undone.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Keep</AlertDialogCancel>
                      <AlertDialogAction variant="destructive" disabled={busy || saving} onClick={onDelete}>
                        Delete routine
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {(saving || stale || action === "run" || action === "stop") && (
          <p role="status" className="px-8 pb-2 text-xs text-muted-foreground">
            {stale ? "Refresh to check schedule" : <Pending>{saving ? "Saving schedule…" : action === "run" ? "Requesting run…" : "Stopping script…"}</Pending>}
          </p>
        )}
        <CollapsibleContent className="flex min-w-0 flex-col gap-2 border-t border-border py-3">
          <p className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
            <span>{r.kind === "script" ? "Script" : AGENT_NAMES[r.agent]}</span>
            {r.lastRunAt && <span>Last run {fmtTime(r.lastRunAt)}</span>}
          </p>
          <p className={cn("whitespace-pre-wrap break-words text-sm", r.kind === "script" && "font-mono")}>{content}</p>
          <h3 className="text-sm font-medium">History</h3>
          <div className="flex min-w-0 flex-col gap-1.5" aria-busy={historyLoading}>
            {historyError && <Alert variant="destructive" className="flex flex-col gap-2">
              <p>Couldn't load history. {historyError}</p>
              <Button variant="outline" disabled={historyLoading} onClick={() => void loadHistory()}>Retry history</Button>
            </Alert>}
            {historyLoading && <span role="status" className="text-[12.5px] text-faint"><Pending>Loading history…</Pending></span>}
            {history !== null && (history.length === 0 ? (
              <span className="text-[12.5px] text-faint">No runs yet.</span>
            ) : (
              history.map(run => {
                const status = run.status === "skipped" && routineRunReason(run) === "missed_while_down" ? "Skipped (server was down)" : RUN_LABEL[run.status];
                const time = fmtTime(run.firedAt);
                const taskId = run.taskId;
                return <div key={run.id} className="min-w-0 border-t border-border py-1">
                  {taskId ? <SettingsAction icon={Clock} detail={time} onClick={() => navigate(`/task/${encodeURIComponent(taskId)}`)}>
                    {status}
                  </SettingsAction> : <SettingsField icon={Clock}>
                    <span className={cn("min-w-0 flex-1", (run.status === "failed" || run.status === "interrupted") && "text-destructive")}>{status}</span>
                    <SettingsDetail className="mr-7 max-w-[48%]">{time}</SettingsDetail>
                  </SettingsField>}
                  {run.note && <p className="break-words text-xs text-muted-foreground">{run.note}</p>}
                  {run.exitCode !== undefined && <p className="text-xs text-muted-foreground">Exit code: {run.exitCode}</p>}
                  {run.worktreePath && <p className="break-all text-xs text-muted-foreground">Files: {run.worktreePath}</p>}
                  {run.output && <ScrollArea className="max-h-64 rounded-md bg-muted" viewportProps={{ tabIndex: 0, "aria-label": "Run output" }}><pre className="whitespace-pre-wrap break-words p-2 text-xs">{run.output}</pre></ScrollArea>}
                </div>;
              })
            ))}
          </div>
        </CollapsibleContent>
      </li>
    </Collapsible>
  );
}

export function RoutinesView() {
  const { routines, actions, saving, stale, creating, error: mutationError, readError, refreshing, refresh, toggle, run, stop, remove, create: createRoutine } = useRoutines();
  const { repos, loading: reposLoading, loaded: reposLoaded, error: repoError, refreshing: reposRefreshing, refresh: refreshRepos } = useRepos();
  const repoList = useMemo(() => [...repos.values()], [repos]);
  const [error, setError] = useState("");
  const busy = creating !== null;
  const docked = useAppNavigation()?.desktopSidebar;
  const [selection, select] = useState<string>();
  const [createdIds, setCreatedIds] = useState<string[]>([]);
  const [showForm, setShowForm] = useActionState(`routine:showForm`, false);

  const createToggle = useRef<HTMLButtonElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const listScrollTop = useRef(0);
  const createdRow = useRef<string | null>(null);
  const wasShowingForm = useRef(showForm);
  useLayoutEffect(() => {
    if (showForm === wasShowingForm.current) return;
    wasShowingForm.current = showForm;
    if (viewport.current) viewport.current.scrollTop = showForm ? 0 : listScrollTop.current;
    if (!showForm) {
      const row = createdRow.current && document.getElementById(`routine-row-${createdRow.current}`);
      if (row) row.focus();
      else createToggle.current?.focus({ preventScroll: true });
      createdRow.current = null;
    }
  }, [showForm]);

  function toggleForm() {
    if (!showForm) listScrollTop.current = viewport.current?.scrollTop ?? 0;
    setShowForm(!showForm);
  }

  const [kind, setKind] = useActionState<"agent" | "script">("routine:kind", "agent");
  const [command, setCommand] = useDraft("routine:command");
  const [timeoutSeconds, setTimeoutSeconds] = useActionState<number>("routine:timeout", ROUTINE_POLICY.defaultTimeoutSeconds);

  // create-form state
  const [repoId, setRepoId] = useActionState(`routine:repoId`, "");
  const [agent, setAgent] = useActionState<AgentKind>(`routine:agent`, "claude");
  // Model/effort/permission are remembered PER AGENT across form opens, on keys
  // separate from the dispatch form's — a routine's unattended settings are a
  // distinct intent from an ad-hoc dispatch, so they don't cross-contaminate.
  const [savedPermission, setPermission] = usePersistedMapEntry<Permission>("pref:routine-permission", agent, DEFAULT_PERMISSION[agent]);
  const permission = selectablePermission(agent, savedPermission);
  const [savedModel, saveModel] = usePersistedMapEntry<string>("pref:routine-model", agent, DEFAULT_OPTION);
  const [savedEffort, setEffort] = usePersistedMapEntry<string>("pref:routine-effort", agent, DEFAULT_OPTION);
  const catalog = useAgentCatalog(agent, undefined, showForm && kind === "agent");
  const { model, effort, setModel } = modelSelection(catalog, savedModel, savedEffort, saveModel, setEffort);
  const [preset, setPreset] = useActionState<RoutinePreset>(`routine:preset`, "daily");
  const [hour, setHour] = useActionState<number>(`routine:hour`, ROUTINE_POLICY.defaultHour);
  const [dayOfWeek, setDayOfWeek] = useActionState<number>(`routine:dayOfWeek`, ROUTINE_POLICY.defaultDayOfWeek);
  const [cron, setCron] = useActionState(`routine:cron`, "0 9 * * *"); // only used when preset === "custom"
  const [title, setTitle] = useDraft(`routine:title`);
  const [prompt, setPrompt] = useDraft(`routine:prompt`);

  useEffect(() => {
    if (!reposLoaded) return;
    setRepoId((current) => current && repos.has(current) ? current : repoList[0]?.id ?? "");
  }, [reposLoaded, repos, repoList, setRepoId]);

  async function create(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!repoId) return setError("Add a Space before creating a routine.");
    if (kind === "agent" && !prompt.trim()) return setError("Enter a prompt.");
    if (kind === "script" && !command.trim()) return setError("Enter a script command.");
    const hasTime = preset === "daily" || preset === "weekly" || preset === "weekdays";
    const created = await createRoutine({
        repoId,
        ...(kind === "script" ? { kind, script: { command: command.trim(), timeoutSeconds } }
          : { kind, agent, prompt: prompt.trim(), permission,
            ...(model !== DEFAULT_OPTION ? { model } : {}), ...(effort !== DEFAULT_OPTION ? { effort } : {}) }),
        preset,
        ...(preset === "custom" ? { schedule: cron.trim() } : {}),
        ...(hasTime ? { hour } : {}),
        ...(preset === "weekly" ? { dayOfWeek } : {}),
        ...(title.trim() ? { title: title.trim() } : {}),
      });
    if (created) {
      select(undefined);
      createdRow.current = created.id;
      setCreatedIds(ids => [...ids, created.id]);
      // Clear the one-shot fields only — model/effort/permission persist per
      // agent so the next routine re-opens with the same settings.
      clearDraft("routine:title", kind === "script" ? "routine:command" : "routine:prompt");
      if (kind === "script") setCommand(""); else setPrompt("");
      setTitle("");
      setError("");
      setPreset("daily");
      setShowForm(false);
    }
  }

  const loading = routines === null && refreshing;
  const isEmpty = routines !== null && routines.length === 0;
  const ordered = routines ? [...routines.filter(r => !createdIds.includes(r.id)), ...createdIds.flatMap(id => routines.filter(r => r.id === id))] : [];
  const details = duplicateLabels(ordered, r => r.id, routineTitle,
    r => spaceLabel(r.repoId, repos), scheduleLabel, r => r.kind === "script" ? "Script" : AGENT_NAMES[r.agent]);
  const selected = ordered.find(r => r.id === selection);
  const showRoutine = (id?: string) => { select(id); setShowForm(false); };

  return (
    <AppShell className="max-w-xl">
      <NavigationPanel>
        <NavigationEntry current={!selected && !showForm} disabled={busy} onClick={() => showRoutine()}><List className="text-muted-foreground" />All routines</NavigationEntry>
        {ordered.map(r => <NavigationEntry key={r.id} current={!showForm && selected === r} disabled={busy}
          className={details.has(r.id) ? "min-h-12" : undefined} title={routineTitle(r)}
          aria-description={r.enabled ? scheduleLabel(r) : "Paused"} onClick={() => showRoutine(r.id)}>
          {r.kind === "script" ? <Terminal className="text-muted-foreground" /> : <CalendarClock className="text-muted-foreground" />}
          <NavigationLabel detail={details.get(r.id)}>{routineTitle(r)}</NavigationLabel>
          {!r.enabled && <Pause aria-hidden="true" className="ml-auto size-3.5 text-muted-foreground" />}
        </NavigationEntry>)}
      </NavigationPanel>
      <AppBar title={showForm ? "New routine" : "Routines"} back={!!selected && !docked && !showForm}
        backLabel="All routines" onBack={() => showRoutine()}>
        <Button ref={createToggle} variant="secondary" className="rounded-full" disabled={busy}
          aria-expanded={showForm} onClick={toggleForm}>
          {showForm ? <><X data-icon="inline-start" />Close</> : <><Plus data-icon="inline-start" />New routine</>}
        </Button>
      </AppBar>
      <ScrollArea className="flex-1" viewportProps={{ ref: viewport }} contentClassName="flex flex-col gap-5 px-4 pt-1 pb-[calc(var(--safe-bottom)+24px)]">
        {(error || mutationError) && <Alert variant="destructive">{error || mutationError}</Alert>}
        {readError && <Alert variant="destructive"><p>{readError}</p><Button variant="outline" disabled={refreshing} onClick={() => void refresh()}>Retry routines</Button></Alert>}
        {repoError && <Alert variant="destructive"><p>{repoError}</p><Button variant="outline" disabled={reposRefreshing} onClick={() => void refreshRepos().catch(() => {})}>Retry Spaces</Button></Alert>}
        {[...actions].some(([, action]) => action === "delete") && <p role="status" className="text-sm text-muted-foreground"><Pending>Deleting routine…</Pending></p>}

        {loading && !showForm && (
          <div aria-label="Loading routines" aria-busy="true">
            {[0, 1, 2].map(i => <div key={i} className="flex min-h-14 items-center gap-3 px-2">
              <Skeleton className="h-4 w-1/3" /><Skeleton className="ml-auto h-5 w-10" />
            </div>)}
          </div>
        )}

        {isEmpty && !showForm && <EmptyState icon={CalendarClock} title="No routines yet"
          subtitle="Schedule an agent task or a script to run on your cadence." />}

        {!!routines?.length && <SettingsCard className={showForm ? "hidden" : undefined}><ul aria-label="Routines" className="divide-y divide-border">
          {(selected ? [selected] : ordered).map(r => (
            <RoutineRow key={selected ? "selected:" + r.id : r.id} r={r} detail={details.get(r.id)} initiallyExpanded={!!selected}
              action={actions.get(r.id)} saving={saving.has(r.id)} stale={stale.has(r.id)}
              onToggle={() => toggle(r)}
              onRun={() => void run(r.id)}
              onStop={() => void stop(r.id)}
              onDelete={() => void remove(r.id)}
            />
          ))}
        </ul></SettingsCard>}

        {showForm && (
          <form aria-busy={busy} onSubmit={create}>
            <fieldset disabled={busy} className="flex min-w-0 flex-col gap-5">
              <SettingsGroup label="Run">
                <SettingsCard>
                  <SettingsSelectRow label="Space" icon={Folder} value={repoId} onValueChange={v => v && setRepoId(v)}
                    disabled={reposLoading || !repoList.length} placeholder={reposLoading ? <Pending>Loading Spaces</Pending> : "No Spaces registered"}>
                    <SpaceSelectOptions repos={repos} showBaseRef />
                  </SettingsSelectRow>
                  <Separator />
                  <SettingsField>
                    <span className="shrink-0">Run type</span>
                    <ToggleGroup className="min-w-0 flex-1" type="single" value={kind} onValueChange={value => value && setKind(value as "agent" | "script")} aria-label="Run type">
                      <ToggleGroupItem value="agent">Agent task</ToggleGroupItem>
                      <ToggleGroupItem value="script">Script</ToggleGroupItem>
                    </ToggleGroup>
                  </SettingsField>
                  <Separator />
                  {kind === "agent" ? <>
                    <SettingsField orientation="vertical">
                      <SettingsLabel htmlFor="routine-prompt">Prompt</SettingsLabel>
                      <Textarea id="routine-prompt" value={prompt} onChange={event => setPrompt(event.target.value)}
                        rows={3} placeholder="What should run on this schedule?" />
                    </SettingsField>
                    <Separator />
                    <Sheet repositionInputs={false} autoFocus>
                      <SheetTrigger asChild><SettingsAction icon={SlidersHorizontal} disabled={busy}
                        detail={<>{AGENT_NAMES[agent]}<span className="block text-xs">{permissionLabel(agent, permission)}</span></>}>Agent settings</SettingsAction></SheetTrigger>
                      <AgentSettingsSheetContent title="Agent settings" settings={{
                        agent, onAgentChange: setAgent, catalog, model, onModelChange: setModel, effort,
                        onEffortChange: setEffort, permission, onPermissionChange: setPermission,
                      }} />
                    </Sheet>
                  </> : <>
                    <SettingsField orientation="vertical">
                      <SettingsLabel htmlFor="routine-command">Script command</SettingsLabel>
                      <Textarea id="routine-command" value={command} onChange={event => setCommand(event.target.value)} rows={4}
                        className="font-mono" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="node scripts/report.mjs" />
                      <FieldDescription>Runs as the server account using /bin/sh. Git Spaces use an isolated worktree. Folders run in place. Generated files are retained.</FieldDescription>
                    </SettingsField>
                    <Separator />
                    <SettingsField>
                      <SettingsLabel htmlFor="routine-timeout">Timeout (seconds)</SettingsLabel>
                      <Input id="routine-timeout" className="w-24" type="number" min={1} max={ROUTINE_POLICY.maxTimeoutSeconds} required value={timeoutSeconds}
                        onChange={event => setTimeoutSeconds(Number(event.target.value))} />
                    </SettingsField>
                  </>}
                  <Separator />
                  <SettingsField className="[&>[data-slot=field-label]]:flex-none">
                    <SettingsLabel htmlFor="routine-title">Title (optional)</SettingsLabel>
                    <Input id="routine-title" className="min-w-0 flex-1" value={title} onChange={event => setTitle(event.target.value)} />
                  </SettingsField>
                </SettingsCard>
              </SettingsGroup>

              <SettingsGroup label="Schedule">
                <SettingsCard>
                  <SettingsSelectRow label="Frequency" icon={CalendarClock} value={preset} onValueChange={v => v && setPreset(v as RoutinePreset)}>
                    {PRESETS.map(p => <SelectItem key={p} value={p}>{PRESET_LABEL[p]}</SelectItem>)}
                  </SettingsSelectRow>
                  {preset === "weekly" && <><Separator />
                    <SettingsSelectRow label="Day" icon={CalendarDays} value={String(dayOfWeek)} onValueChange={v => v && setDayOfWeek(Number(v))}>
                      {DOW.map((day, i) => <SelectItem key={day} value={String(i)}>{day}</SelectItem>)}
                    </SettingsSelectRow>
                  </>}
                  {(preset === "daily" || preset === "weekly" || preset === "weekdays") && <><Separator />
                    <SettingsSelectRow label="Time" icon={Clock} value={String(hour)} onValueChange={v => v && setHour(Number(v))}>
                      {Array.from({ length: 24 }, (_, h) => <SelectItem key={h} value={String(h)}>{hhmm(h)}</SelectItem>)}
                    </SettingsSelectRow>
                  </>}
                  {preset === "custom" && <><Separator /><SettingsField orientation="vertical">
                    <SettingsLabel htmlFor="routine-cron">Cron (m h dom mon dow)</SettingsLabel>
                    <Input id="routine-cron" className="font-mono" value={cron} onChange={event => setCron(event.target.value)}
                      placeholder="0 9 * * *" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
                  </SettingsField></>}
                  {preset === "manual" && <FieldDescription className="pb-3">Starts when you choose Run now.</FieldDescription>}
                </SettingsCard>
              </SettingsGroup>

              <Button type="submit" className="w-full" disabled={busy || !repoId}>
                {busy ? <Pending>Creating routine…</Pending> : "Create routine"}
              </Button>
            </fieldset>
          </form>
        )}
      </ScrollArea>
    </AppShell>
  );
}
