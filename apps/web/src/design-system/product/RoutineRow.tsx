import type { ReactNode } from "react";
import { LoadError, ListState, Status } from "@/design-system/patterns/ViewState";
import { Pending } from "@/components/ui/spinner";
import { AGENT_NAMES, routineRunReason } from "@palmagent/shared";
import type { Routine, RoutinePreset, RoutineRun } from "@palmagent/shared";
import { CalendarClock, CalendarDays, Clock, Terminal, MoreHorizontal, Play, Square, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { FieldDescription, FormField } from "@/components/ui/field";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { IconButton } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { SettingsAction, SettingsCard, SettingsField, SettingsSelectRow } from "@/components/SettingsLayout";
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
  detail?: string;
  action?: "run" | "stop" | "delete";
  saving: boolean;
  stale: boolean;
  onToggle: () => void;
  onRun: () => void;
  onStop: () => void;
  onDelete: () => void;
};

export function RoutineRow({ r, detail, expanded, onExpand, action, saving, stale, onToggle, onRun, onStop, onDelete, children }: RoutineRowProps & {
  expanded: boolean; onExpand(value: boolean): void; children: ReactNode;
}) {
  const busy = !!action;
  const content = r.script?.command ?? r.prompt;
  const title = routineTitle(r);
  const name = detail ? title + " · " + detail : title;
  const schedule = scheduleLabel(r);
  const blocked = busy || saving || stale;

  return (
    <Collapsible asChild open={expanded} onOpenChange={onExpand}>
      <li className="@container/routine">
        <div className="flex flex-wrap items-center justify-end gap-x-1 @max-[21rem]/routine:pb-1">
          <CollapsibleTrigger asChild>
            <SettingsAction icon={r.kind === "script" ? Terminal : CalendarClock}
              className="min-h-14 min-w-0 flex-1 gap-2 @max-[21rem]/routine:basis-full"
              id={`routine-row-${r.id}`} aria-describedby={`schedule-${r.id}`} aria-label={`Details and history for ${name}`}>
              <span className="line-clamp-2 wrap-anywhere">{title}</span>
              <span id={`schedule-${r.id}`} className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                {detail && <span className="wrap-anywhere">{detail}</span>}
                {!detail?.split(" · ").includes(schedule) && <span className={cn(r.preset === "custom" && "font-mono wrap-anywhere")}>{schedule}</span>}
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
          {children}
        </CollapsibleContent>
      </li>
    </Collapsible>
  );
}

export function RoutineHistory({ history, historyLoading, historyError, loadHistory, onOpen }: {
  history: RoutineRun[] | null; historyLoading: boolean; historyError: string;
  loadHistory(): void; onOpen(taskId: string): void;
}) {
  return <div className="flex min-w-0 flex-col gap-1.5" aria-busy={historyLoading}>
    <ListState compact hasRows={!!history?.length} loading={historyLoading} label="Loading history"
      error={historyError && <LoadError busy={historyLoading} onRetry={() => void loadHistory()} label="Retry history" pendingLabel="Loading history…">
        Couldn't load history. {historyError}
      </LoadError>}
      empty={history && <Status>No runs yet.</Status>} />
    {history?.map(run => {
      const status = run.status === "skipped" && routineRunReason(run) === "missed_while_down" ? "Skipped (server was down)" : RUN_LABEL[run.status];
      const time = fmtTime(run.firedAt);
      const taskId = run.taskId;
      return <div key={run.id} className="min-w-0 border-t border-border py-1">
        {taskId ? <SettingsAction icon={Clock} detail={time} onClick={() => onOpen(taskId)}>
          {status}
        </SettingsAction> : <SettingsField icon={Clock}>
          <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-2">
            <span className={cn("wrap-anywhere", (run.status === "failed" || run.status === "interrupted") && "text-destructive")}>{status}</span>
            <time className="text-sm text-muted-foreground" dateTime={new Date(run.firedAt).toISOString()}>{time}</time>
          </span>
        </SettingsField>}
        {run.note && <p className="break-words text-xs text-muted-foreground">{run.note}</p>}
        {run.exitCode !== undefined && <p className="text-xs text-muted-foreground">Exit code: {run.exitCode}</p>}
        {run.worktreePath && <p className="break-all text-xs text-muted-foreground">Files: {run.worktreePath}</p>}
        {run.output && <ScrollArea className="max-h-64 rounded-md bg-muted" viewportProps={{ tabIndex: 0, "aria-label": "Run output" }}><pre className="whitespace-pre-wrap break-words p-2 text-xs">{run.output}</pre></ScrollArea>}
      </div>;
    })}
  </div>;
}
