import { PinkyHeader } from "./product/PinkyHeader";
import { ActivityExample, AttachmentExample, DecisionExample, IndicatorExample, QuestionExample, QueueExample } from "./ProductDetails";
import { RoutineRow as Row, RoutineHistory, RoutineSchedule, scheduleLabel } from "./product/RoutineRow";
import { Button } from "@/components/ui/button";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { useDesktop } from "@/hooks/useDesktop";
import { Folder } from "lucide-react";
import type { Repo, Routine as RoutineModel, RoutinePreset, RoutineRun } from "@palmagent/shared";
import { AgentTag, RepoChip, StatusBadge } from "../components/chips";
import { ComposerExample, DockExample, MessageExample, PinkyThread, PreviewComposer, SessionEntryExample, TaskRowExample, TaskStatusChoice, type ExampleStatus } from "./ProductExamples";
import { SettingsCard, SettingsSelectRow } from "../components/SettingsLayout";
import { SpaceRow as WorkspaceRow } from "@/design-system/product/SpaceRow";
import { spaceQualifier } from "../space-context";
import { SpaceSelectOptions } from "../components/SpaceSelectOptions";
import { SelectItem } from "../components/ui/select";
import { Inline, Text } from "./primitives/layout";
import { Choice, Example, Flag } from "./Example";

const meta = { title: "PDS/Product", parameters: { layout: "fullscreen" } } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const spaces = new Map<string, Repo>(["design", "research"].map(id => [id, {
  id, name: "Workspace", path: `/projects/${id}/workspace`, vcs: "git", defaultBaseRef: "main", createdAt: 0,
}]));

function TaskExample() {
  const [status, setStatus] = useState<ExampleStatus>("running");
  const [isolated, setIsolated] = useState(true);
  return <Example title="Task" usage="Show the project above the title. Pair a colored status indicator with its text label."
    controls={<><TaskStatusChoice value={status} change={setStatus} />
      <Flag label="Isolated workspace" value={isolated} change={setIsolated} /></>}
    code={'<RepoChip repo={repo} isolated={isolated} />\n<StatusBadge status={task.status} />'}
    properties={{ repo: "The task’s project.", isolated: "Show the worktree indicator.", status: "Use the task state to resolve both the label and tone." }}>
    <RepoChip repo={spaces.get("design")} isolated={isolated} />
    <Text variant="title">Review the search experience</Text>
    <Inline wrap className="justify-between"><StatusBadge status={status === "stopped" ? "idle" : status} interrupted={status === "stopped"} /><AgentTag agent="codex" /></Inline>
  </Example>;
}

function SpaceExample() {
  const [value, setValue] = useState("design");
  const [base, setBase] = useState(false);
  const [latest] = useState(() => Date.now() - 3 * 60_000);
  return <Example title="Space" usage="Include enough path context to distinguish two workspaces with the same name."
    controls={<Flag label="Show base branch" value={base} change={setBase} />}
    code={'<SpaceRow repo={repo} qualifier={spaceQualifier(repo, repos)} activity={activity} onSelect={select} />\n<SpaceSelectOptions repos={repos} showBaseRef={showBaseRef} />'}
    properties={{ repo: "The Space shown in the row.", qualifier: "The shortest unique path suffix.", activity: "Recent work and requests for attention.",
      onSelect: "Open the Space. This example updates the picker.", repos: "All spaces used to resolve duplicate names.", options: "Optional subset of choices.", showBaseRef: "Show the default starting point." }}>
    <ul data-pds-density="comfortable" className="divide-y" aria-label="Spaces list">
      {Array.from(spaces.values(), repo => <li key={repo.id}>
        <WorkspaceRow repo={repo} current={value === repo.id} qualifier={spaceQualifier(repo, spaces)}
          onSelect={() => setValue(repo.id)} activity={repo.id === "design" ? { latest, attention: 1, running: 1, queued: 0 } : undefined} />
      </li>)}
    </ul>
    <SettingsCard><SettingsSelectRow label="Space" icon={Folder} value={value} onValueChange={setValue}>
      <SpaceSelectOptions repos={spaces} showBaseRef={base} />
    </SettingsSelectRow></SettingsCard>
    <output className="text-sm text-muted-foreground wrap-anywhere">{spaces.get(value)?.path}</output>
  </Example>;
}

function PinkyExample() {
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<string[]>([]);
  return <Example title="Pinky" usage="Answer either worker in the conversation or send a separate message. Choosing an answer keeps your draft intact."
    code={'<PinkyMessage>\n  <Message author="assistant" actions={inlineQuestion}>\n    {question}\n  </Message>\n</PinkyMessage>'}
    properties={{ actions: "Render the question with its message.", draft: "Keep answers by request, separate from the main draft.", busy: "Disable only the pending request." }}>
    <PinkyHeader floating={false} as="h2" title="Pinky" />
    <PinkyThread messages={messages} />
    <PreviewComposer mode="Pinky" draft={draft} change={setDraft} send={text => setMessages([...messages, text])} />
  </Example>;
}

function RoutineExample() {
  const [preset, setPreset] = useState<RoutinePreset>("daily");
  const [hour, setHour] = useState(9);
  const [dayOfWeek, setDayOfWeek] = useState(1);
  const [cron, setCron] = useState("0 9 * * *");
  const [now] = useState(Date.now);
  const schedule = preset === "manual" ? "" : preset === "custom" ? cron : preset === "hourly" ? "0 * * * *"
    : `0 ${hour} * * ${preset === "weekly" ? dayOfWeek : preset === "weekdays" ? "1-5" : "*"}`;
  const routine: RoutineModel = { id: "review", agent: "codex", repoId: "design", title: "Project review",
    preset, schedule, prompt: "Review open tasks", permission: "default", enabled: true, createdAt: now, updatedAt: now };
  return <Example title="Routine" usage="Choose a schedule and review the resulting cadence. This example does not schedule a run."
    code={'<RoutineSchedule {...fields} />'}
    properties={{ preset: "Choose a cadence or enter a custom expression.", hour: "Local hour for scheduled runs.", dayOfWeek: "Day for weekly schedules.", cron: "A custom five-field expression." }}>
    <RoutineSchedule preset={preset} setPreset={setPreset} hour={hour} setHour={setHour}
      dayOfWeek={dayOfWeek} setDayOfWeek={setDayOfWeek} cron={cron} setCron={setCron} />
    <output className="text-sm wrap-anywhere">{scheduleLabel(routine)}</output>
  </Example>;
}

function RoutineRowExample() {
  const desktop = useDesktop();
  const [expanded, expand] = useState(desktop);
  const [script, chooseScript] = useState(false);
  const [enabled, toggle] = useState(true);
  const [removed, remove] = useState(false);
  const [stale, setStale] = useState(false);
  const [error, fail] = useState(false);
  const [history, update] = useState<RoutineRun[]>(() => [
    { id: 2, routineId: "review", firedAt: Date.now(), status: "fired" },
    { id: 1, routineId: "review", firedAt: Date.now() - 86400000, status: "skipped", note: "missed while the server was down" },
  ]);
  const switchKind = (value: boolean) => {
    chooseScript(value);
    update(rows => rows.map(row => row.status === "skipped" ? row : { ...row, status: value ? "succeeded" : "fired" }));
  };
  const record = (status: RoutineRun["status"]) => {
    update(previous => [{ id: previous.length + 1, routineId: "review", firedAt: Date.now(), status }, ...previous]);
    expand(true);
  };
  const routine: RoutineModel = { id: "review", agent: "codex", repoId: "design", title: "모바일과 데스크톱의 작업 전환 동작 확인",
    ...(script ? { kind: "script" as const, script: { command: "pnpm test", timeoutSeconds: 300 }, prompt: "" }
      : { prompt: "Check recent changes to the task list and report any regressions." }),
    preset: "daily", schedule: "0 9 * * *", permission: "default", enabled, createdAt: history[history.length - 1].firedAt,
    updatedAt: history[0].firedAt, lastRunAt: history[0].firedAt };
  return <Example title="Routine row" usage="Open the schedule and inspect recent runs. Actions only affect this sample."
    controls={<><Flag label="Script" value={script} change={switchKind} /><Flag label="Stale schedule" value={stale} change={setStale} /><Flag label="History error" value={error} change={value => { fail(value); expand(true); }} /></>}
    code={'<RoutineRow {...actions} r={routine} expanded={open} onExpand={expand}>\n  <RoutineHistory {...history} />\n</RoutineRow>'}
    properties={{ expanded: "Open history on demand.", stale: "Wait for fresh schedule data before running.", saving: "Keep the pending state local to the row." }}>
    {removed ? <Button variant="outline" onClick={() => remove(false)}>Restore sample</Button> :
      <SettingsCard><ul><Row r={routine} expanded={expanded} onExpand={expand} saving={false} stale={stale}
        onRun={() => record(script ? "running" : "manual")} onStop={() => record("interrupted")} onDelete={() => remove(true)} onToggle={() => toggle(!enabled)}>
        <RoutineHistory history={history} historyError={error ? "Connection lost." : ""} historyLoading={false}
          loadHistory={() => fail(false)} onOpen={() => expand(true)} />
      </Row></ul></SettingsCard>}
  </Example>;
}

function SpaceRowExample() {
  const [loading, setLoading] = useState(false);
  const [attention, setAttention] = useState(true);
  const [selected, select] = useState("design");
  const [latest] = useState(Date.now);
  return <Example title="Space row" usage="Select a workspace by its path when names match. Recent activity stays beside the correct workspace."
    controls={<><Flag label="Loading activity" value={loading} change={setLoading} /><Flag label="Needs input" value={attention} change={setAttention} /></>}
    code={'<SpaceRow repo={repo} activity={activity} qualifier={path} onSelect={select} />'}
    properties={{ qualifier: "Shortest unique path suffix.", loading: "Keep the workspace available during refresh.", current: "Mark the selected row." }}>
    <ul aria-label="Spaces" className="divide-y">{Array.from(spaces.values(), repo => <li key={repo.id}>
      <WorkspaceRow repo={repo} qualifier={spaceQualifier(repo, spaces)} current={repo.id === selected}
        onSelect={() => select(repo.id)} loading={loading}
        activity={{ latest, attention: attention && repo.id === "design" ? 1 : 0, running: 1, queued: 0 }} />
    </li>)}</ul>
  </Example>;
}

export const Question: Story = { render: () => <QuestionExample /> };
export const Decision: Story = { render: () => <DecisionExample /> };
export const Activity: Story = { render: () => <ActivityExample /> };
export const MessageQueue: Story = { name: "MessageQueue", render: () => <QueueExample /> };
export const ContextIndicator: Story = { name: "ContextIndicator", render: () => <IndicatorExample /> };
export const Attachment: Story = { render: () => <AttachmentExample /> };
export const RoutineRow: Story = { name: "RoutineRow", render: () => <RoutineRowExample /> };
export const SpaceRow: Story = { name: "SpaceRow", render: () => <SpaceRowExample /> };
export const Task: Story = { render: () => <TaskExample /> };
export const Space: Story = { render: () => <SpaceExample /> };
export const Pinky: Story = { render: () => <PinkyExample /> };
export const Routine: Story = { render: () => <RoutineExample /> };

export const TaskRow: Story = { name: "TaskRow", render: () => <TaskRowExample /> };
export const SessionEntry: Story = { name: "SessionEntry", render: () => <SessionEntryExample /> };
export const Composer: Story = { render: () => <ComposerExample /> };
export const Message: Story = { render: () => <MessageExample /> };
export const ConversationDock: Story = { name: "ConversationDock", render: () => <DockExample /> };
