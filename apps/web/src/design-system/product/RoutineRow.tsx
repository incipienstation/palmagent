import { ActionMenu, OpenOverlayItem } from "@/design-system/patterns/ActionMenu";
import { useRef, useState } from "react";
import { ActionFeedback, Status } from "@/design-system/patterns/Feedback";
import { ViewState } from "@/design-system/patterns/ViewState";
import { Pending } from "@/components/ui/spinner";
import { AGENT_NAMES, routineRunReason } from "@palmagent/shared";
import type { Routine, RoutinePreset, RoutineRun } from "@palmagent/shared";
import { CalendarClock, CalendarDays, ChevronRight, CircleAlert, CircleCheck, CircleMinus, Clock, Terminal, MoreHorizontal, Play, Square, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { FieldDescription, FormField } from "@/components/ui/field";
import { ConfirmDialog } from "@/design-system/patterns/ConfirmDialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Button, IconButton } from "@/components/ui/button";
import { DetailRows, DetailSection } from "../patterns/Detail";
import { Item } from "../primitives/Item";
import { Icon, Text } from "../primitives/layout";
import { Disclosure, DisclosureContent, DisclosureTrigger } from "@/design-system/patterns/Disclosure";
import { DropdownMenu, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { SettingsAction, SettingsCard, SettingsSelectRow } from "@/components/SettingsLayout";
import { SelectItem } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";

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
export function scheduleLabel(r: Routine): string {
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

export function routineTitle(r: Routine) {
  return r.title?.trim() || (r.script?.command ?? r.prompt).trim().split("\n")[0];
}

export function RoutineSchedule({ preset, setPreset, hour, setHour, dayOfWeek, setDayOfWeek, cron, setCron }: {
  preset: RoutinePreset; setPreset(value: RoutinePreset): void;
  hour: number; setHour(value: number): void; dayOfWeek: number; setDayOfWeek(value: number): void;
  cron: string; setCron(value: string): void;
}) {
  return <SettingsCard>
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
    {preset === "custom" && <><Separator /><FormField variant="settings" id="routine-cron" label="Cron (m h dom mon dow)">
      <Input className="font-mono" value={cron} onChange={event => setCron(event.target.value)}
        placeholder="0 9 * * *" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
    </FormField></>}
    {preset === "manual" && <FieldDescription className="pb-3">Starts when you choose Run now.</FieldDescription>}
  </SettingsCard>;
}

export type RoutineRowProps = {
  r: Routine;
  detail?: string[];
  error?: string;
  action?: "run" | "stop" | "delete";
  saving: boolean;
  stale: boolean;
  onToggle: () => void;
  onRun: () => void;
  onStop: () => void;
  onDelete: () => void;
};

export function RoutineRow({ r, detail, expanded, onExpand, action, error, saving, stale, onToggle, onRun, onStop, onDelete, ...runs }: RoutineRowProps & HistoryProps & {
  expanded: boolean; onExpand(value: boolean): void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [confirm, setConfirm] = useState(false);
  const busy = !!action;
  const content = r.script?.command ?? r.prompt;
  const title = routineTitle(r);
  const qualifier = detail?.join(" · ");
  const name = qualifier ? title + " · " + qualifier : title;
  const schedule = scheduleLabel(r);
  const blocked = busy || saving || stale;

  return (
    <Disclosure asChild open={expanded} onOpenChange={onExpand}>
      <li className="@container/routine">
        <div className="flex flex-wrap items-center justify-end gap-x-1 @max-[18rem]/routine:pb-1">
          <DisclosureTrigger asChild>
            <SettingsAction icon={r.kind === "script" ? Terminal : undefined}
              className="min-h-14 min-w-0 flex-1 gap-2 @max-[18rem]/routine:basis-full"
              id={`routine-row-${r.id}`} aria-describedby={`schedule-${r.id}`} aria-label={`Details and history for ${name}`}>
              <span className="line-clamp-2 wrap-anywhere">{title}</span>
              <span id={`schedule-${r.id}`} className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                {qualifier && <span className="wrap-anywhere">{qualifier}</span>}
                {!detail?.includes(schedule) && <span className={cn(r.preset === "custom" && "font-mono wrap-anywhere")}>{schedule}</span>}
                {r.enabled && r.preset !== "manual" && r.nextRunAt && <span>{fmtNext(r.nextRunAt)}</span>}
              </span>
            </SettingsAction>
          </DisclosureTrigger>
          <Switch checked={r.enabled} aria-busy={saving} onCheckedChange={onToggle} disabled={busy || stale}
            aria-label={`Enabled for ${name}`} />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton ref={trigger} className="text-muted-foreground" aria-label={`Actions for ${name}`}><MoreHorizontal /></IconButton>
            </DropdownMenuTrigger>
            <ActionMenu>
              <DropdownMenuGroup>
                <DropdownMenuItem disabled={blocked} onSelect={onRun}><Play />Run now</DropdownMenuItem>
                {r.kind === "script" && <DropdownMenuItem disabled={blocked} onSelect={onStop}><Square />Stop script</DropdownMenuItem>}
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <OpenOverlayItem variant="destructive" disabled={busy || saving} onOpen={() => setConfirm(true)}>
                  <Trash2 />Delete routine
                </OpenOverlayItem>
              </DropdownMenuGroup>
            </ActionMenu>
          </DropdownMenu>
        </div>
        {confirm && <ConfirmDialog open onOpenChange={setConfirm} returnFocus={trigger}
          title="Delete this routine?"
          description={<>It will stop firing on its schedule. Tasks it already created stay in your
            inbox. Script files stay on disk. This can't be undone.</>}
          cancel="Keep" confirm="Delete routine"
          destructive disabled={busy || saving} onConfirm={onDelete} />}
        <ActionFeedback pending={saving || busy} error={error} />
        {(saving || stale || action === "run" || action === "stop") && (
          <p role="status" className="pb-2 text-xs text-muted-foreground">
            {stale ? "Refresh to check schedule" : <Pending>{saving ? "Saving schedule…" : action === "run" ? "Requesting run…" : "Stopping script…"}</Pending>}
          </p>
        )}
        <DisclosureContent className="flex min-w-0 flex-col gap-4 border-t py-3">
          <DetailSection title={r.kind === "script" ? "Script" : AGENT_NAMES[r.agent]}
            action={!!r.lastRunAt && r.lastRunAt !== runs.history?.[0]?.firedAt &&
              <Text variant="note" tone="muted">Last run {fmtTime(r.lastRunAt)}</Text>}>
            <p className={cn("whitespace-pre-wrap text-sm", r.kind === "script" && "font-mono")}>{content}</p>
          </DetailSection>
          <DetailSection title="History"><RoutineHistory {...runs} /></DetailSection>
        </DisclosureContent>
      </li>
    </Disclosure>
  );
}

type HistoryProps = {
  history: RoutineRun[] | null; historyLoading: boolean; historyError: string;
  loadHistory(): void; onOpen(taskId: string): void;
};

function RoutineHistory({ history, historyLoading, historyError, loadHistory, onOpen }: HistoryProps) {
  return <div className="flex min-w-0 flex-col gap-1.5" aria-busy={historyLoading}>
    <ViewState compact hasRows={!!history?.length} pending={historyLoading} loaded={history !== null} label="Loading history"
      error={historyError && "Couldn't load history. " + historyError}
      retry={{ busy: historyLoading, onRetry: () => void loadHistory(), label: "Retry history", pendingLabel: "Loading history…" }}
      empty={history && <Status>No runs yet.</Status>} />
    {!!history?.length && <DetailRows>{history.map(run => {
      const missed = run.status === "skipped" && routineRunReason(run) === "missed_while_down";
      const status = missed ? "Skipped (server was down)" : RUN_LABEL[run.status];
      const note = missed && run.note === "missed while the server was down" ? undefined : run.note;
      const time = fmtTime(run.firedAt);
      const taskId = run.taskId;
      const failed = run.status === "failed" || run.status === "interrupted";
      const outcome = failed ? <Icon icon={CircleAlert} tone="danger" />
        : run.status === "succeeded" ? <Icon icon={CircleCheck} tone="success" />
        : <Icon icon={run.status === "skipped" ? CircleMinus : Clock} tone="muted" />;
      const row = <Item inset={false} start={outcome}
        label={<Text variant="control" tone={failed ? "danger" : "default"}>{status}</Text>}
        value={<time dateTime={new Date(run.firedAt).toISOString()}>{time}</time>}
        description={(note || run.exitCode !== undefined || run.worktreePath) && <span className="flex flex-col">
          {note && <span>{note}</span>}
          {run.exitCode !== undefined && <span>Exit code: {run.exitCode}</span>}
          {run.worktreePath && <span>Files: {run.worktreePath}</span>}
        </span>}
        end={taskId && <Icon icon={ChevronRight} tone="muted" size="inline" />} />;
      return <li key={run.id} className="min-w-0 py-1">
        {taskId ? <Button variant="ghost" size="item" onClick={() => onOpen(taskId)}>{row}</Button> : row}
        {run.output && <ScrollArea className="max-h-64 rounded-md bg-muted" viewportProps={{ tabIndex: 0, "aria-label": "Run output" }}><pre className="whitespace-pre-wrap break-words p-2 text-xs">{run.output}</pre></ScrollArea>}
      </li>;
    })}</DetailRows>}
  </div>;
}
