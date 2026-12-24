import { RoutineRow, RoutineHistory, RoutineSchedule, routineTitle, scheduleLabel, type RoutineRowProps } from "@/design-system/product/RoutineRow";
import { ActionFeedback, LoadError, Status } from "@/design-system/patterns/Feedback";
import { useReadError } from "@/hooks/useReadError";
import { ViewState } from "@/design-system/patterns/ViewState";
import { DetailScreen } from "@/design-system/screens/DetailScreen";
import { NavigationEntry } from "@/design-system/patterns/Navigation";
import { duplicateLabels } from "../lib/duplicate-labels";
import { spaceLabel } from "../space-context";
import { ListDetail } from "@/design-system/patterns/ListDetail";
import { Pending } from "@/components/ui/spinner";
import { AGENT_NAMES, ROUTINE_POLICY } from "@palmagent/shared";
import { useQuery } from "@tanstack/react-query";
import { useRepos } from "../hooks/useRepos";
import { useRoutines } from "../hooks/useRoutines";
import { useActionState } from "../action-state";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { AgentKind, Permission, RoutinePreset } from "@palmagent/shared";
import { CalendarClock, Folder, List, Pause, SlidersHorizontal, Terminal, Plus, X } from "lucide-react";
import { EditField, EditForm, FormActions } from "@/design-system/patterns/EditForm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SettingsAction, SettingsCard, SettingsField, SettingsGroup, SettingsLabel, SettingsSelectRow } from "./SettingsLayout";
import { Sheet, SheetTrigger } from "./ui/sheet";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { DEFAULT_OPTION, DEFAULT_PERMISSION } from "../api";
import { routineRunsQueryOptions } from "../client-queries";
import { modelSelection, useAgentCatalog } from "../model-catalog";
import { useDraft, clearDraft, usePersistedMapEntry } from "../hooks/useDraft";
import { navigate } from "../router";
import { useAppNavigation } from "./AppNavigation";
import { AppBar } from "./AppShell";
import { SpaceSelectOptions } from "./SpaceSelectOptions";
import { EmptyState } from "./EmptyState";
import { AgentSettingsSheetContent, permissionLabel, selectablePermission } from "./AgentSettings";

// Routines: recurring agent tasks or scripts, with shared cadence and history.

function RoutineListItem({ initiallyExpanded, ...props }: RoutineRowProps & { initiallyExpanded: boolean }) {
  const { r } = props;
  const [showHistory, setShowHistory] = useState(initiallyExpanded);
  const runKind = r.kind === "script" ? "script" : "agent";
  const historyQuery = useQuery({ ...routineRunsQueryOptions(r.id, runKind), enabled: showHistory });
  const history = historyQuery.data ?? null;
  const historyLoading = historyQuery.isFetching;
  const historyError = useReadError(historyQuery);
  const loadHistory = () => historyQuery.refetch();
  return <RoutineRow {...props} expanded={showHistory} onExpand={setShowHistory}>
    <RoutineHistory history={history} historyLoading={historyLoading} historyError={historyError}
      loadHistory={loadHistory} onOpen={taskId => navigate(`/task/${encodeURIComponent(taskId)}`)} />
  </RoutineRow>;
}

export function RoutinesView() {
  const { routines, actions, saving, stale, creating, createError, failures, readError, refreshing, refresh, toggle, run, stop, remove, create: createRoutine } = useRoutines();
  const { repos, loading: reposLoading, loaded: reposLoaded, error: repoError, refreshing: reposRefreshing, refresh: refreshRepos } = useRepos();
  const repoList = useMemo(() => [...repos.values()], [repos]);
  const busy = creating !== null;
  const docked = useAppNavigation()?.desktopSidebar;
  const [lastRoutine, remember] = useActionState("routine:last", "");
  const [selection, select] = useState<string | null>();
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

  const errors = kind === "agent" ? { "routine-prompt": prompt.trim() ? undefined : "Enter a prompt." }
    : { "routine-command": command.trim() ? undefined : "Enter a script command." };

  async function create() {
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
      select(docked ? created.id : undefined);
      remember(created.id);
      createdRow.current = created.id;
      setCreatedIds(ids => [...ids, created.id]);
      // Clear the one-shot fields only — model/effort/permission persist per
      // agent so the next routine re-opens with the same settings.
      clearDraft("routine:title", kind === "script" ? "routine:command" : "routine:prompt");
      if (kind === "script") setCommand(""); else setPrompt("");
      setTitle("");
      setPreset("daily");
      setShowForm(false);
    }
  }

  const loading = routines === null && refreshing;
  const ordered = routines ? [...routines.filter(r => !createdIds.includes(r.id)), ...createdIds.flatMap(id => routines.filter(r => r.id === id))] : [];
  const details = duplicateLabels(ordered, r => r.id, routineTitle,
    r => spaceLabel(r.repoId, repos), scheduleLabel, r => r.kind === "script" ? "Script" : AGENT_NAMES[r.agent]);
  // A visible sidebar already lists the routines. Keep the overview available
  // on explicit request, including when the sidebar is collapsed.
  const selected = ordered.find(r => r.id === selection) ??
    (docked && selection !== null ? ordered.find(r => r.id === lastRoutine) ?? ordered[0] : undefined);
  // Retain the automatically opened history when the sidebar closes.
  const selectedId = selected?.id;
  useEffect(() => {
    if (selectedId && selection !== selectedId) select(selectedId);
  }, [selectedId, selection]);
  const showRoutine = (id: string | null = null) => {
    if (id) remember(id);
    select(id);
    setShowForm(false);
  };

  return (
    <ListDetail selected={showForm ? undefined : selected?.id} scrollKey={routines ? "routines" : undefined}
      backLabel="All routines" onBack={() => showRoutine()} list={<>
        <NavigationEntry current={!selected && !showForm} disabled={busy} onClick={() => showRoutine()} start={<List />}>All routines</NavigationEntry>
        {loading && !readError && <ViewState compact pending loaded={false} hasRows={false} label="Loading routines" />}
        {ordered.map(r => <NavigationEntry key={r.id} current={!showForm && selected === r} disabled={busy}
          description={details.get(r.id)} title={routineTitle(r)}
          start={r.kind === "script" ? <Terminal /> : <CalendarClock />}
          end={!r.enabled && <Pause aria-hidden className="size-3.5 text-muted-foreground" />}
          aria-description={r.enabled ? scheduleLabel(r) : "Paused"} onClick={() => showRoutine(r.id)}>
          {routineTitle(r)}
        </NavigationEntry>)}
      </>}>
      {back => <DetailScreen header={<AppBar title={showForm ? "New routine" : selected ? "Routine" : "Routines"} {...back}>
        <Button ref={createToggle} variant="ghost" shape="pill" disabled={busy}
          aria-expanded={showForm} onClick={toggleForm}>
          {showForm ? <><X data-icon="inline-start" />Close</> : <><Plus data-icon="inline-start" />New routine</>}
        </Button>
      </AppBar>} viewportProps={{ ref: viewport }}>
        {repoError && <LoadError label="Retry Spaces" busy={reposRefreshing} onRetry={() => void refreshRepos().catch(() => {})}>{repoError}</LoadError>}
        {[...actions].some(([, action]) => action === "delete") && <Status pending>Deleting routine…</Status>}
        <ViewState hasRows={!!routines?.length || showForm} loaded={routines !== null || showForm}
          pending={refreshing && !showForm} label="Loading routines" refreshLabel="Refreshing routines"
          error={readError} errorTitle={routines === null ? "Couldn’t load routines" : undefined}
          retry={{ label: "Retry routines", busy: refreshing, onRetry: () => void refresh() }}
          empty={routines && <EmptyState icon={CalendarClock} title="No routines yet"
            subtitle="Schedule an agent task or a script to run on your cadence." />} />

        {!!routines?.length && <SettingsCard className={showForm ? "hidden" : undefined}><ul aria-label="Routines" className="divide-y divide-border">
          {(selected ? [selected] : ordered).map(r => (
            <RoutineListItem key={selected ? "selected:" + r.id : r.id} r={r} detail={details.get(r.id)} initiallyExpanded={!!selected}
              action={actions.get(r.id)} error={failures.get(r.id)} saving={saving.has(r.id)} stale={stale.has(r.id)}
              onToggle={() => toggle(r)}
              onRun={() => void run(r.id)}
              onStop={() => void stop(r.id)}
              onDelete={() => void remove(r.id)}
            />
          ))}
        </ul></SettingsCard>}

        {showForm && (
          <EditForm busy={busy} disabled={!repoId} errors={errors} onSubmit={create}>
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
                    <EditField variant="settings" id="routine-prompt" label="Prompt">
                      <Textarea value={prompt} onChange={event => setPrompt(event.target.value)}
                        rows={3} placeholder="What should run on this schedule?" />
                    </EditField>
                    <Separator />
                    <Sheet autoFocus>
                      <SheetTrigger asChild><SettingsAction icon={SlidersHorizontal} disabled={busy}
                        detail={<>{AGENT_NAMES[agent]}<span className="block text-xs">{permissionLabel(agent, permission)}</span></>}>Agent settings</SettingsAction></SheetTrigger>
                      <AgentSettingsSheetContent title="Agent settings" settings={{
                        agent, onAgentChange: setAgent, catalog, model, onModelChange: setModel, effort,
                        onEffortChange: setEffort, permission, onPermissionChange: setPermission,
                      }} />
                    </Sheet>
                  </> : <>
                    <EditField variant="settings" id="routine-command" label="Script command"
                      description="Runs as the server account using /bin/sh. Git Spaces use an isolated worktree. Folders run in place. Generated files are retained.">
                      <Textarea value={command} onChange={event => setCommand(event.target.value)} rows={4}
                        className="font-mono" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="node scripts/report.mjs" />
                    </EditField>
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
                <RoutineSchedule preset={preset} setPreset={setPreset} hour={hour} setHour={setHour}
                  dayOfWeek={dayOfWeek} setDayOfWeek={setDayOfWeek} cron={cron} setCron={setCron} />
              </SettingsGroup>

              <ActionFeedback pending={busy} error={createError} />
              <FormActions action="Create routine" />
            </fieldset>
          </EditForm>
        )}
      </DetailScreen>}
    </ListDetail>
  );
}
