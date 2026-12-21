import { PinkyHeader } from "./product/PinkyHeader";
import { ActivityExample, AttachmentExample, DecisionExample, IndicatorExample, QuestionExample, QueueExample } from "./ProductDetails";
import { InlineOptions, InlineQuestion, InlineResponse } from "./product/Question";
import { RoutineRow as Row, RoutineHistory, RoutineSchedule, scheduleLabel } from "./product/RoutineRow";
import { Button } from "@/components/ui/button";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { Folder } from "lucide-react";
import type { QuestionAnswer, Repo, Routine as RoutineModel, RoutinePreset, RoutineRun, TaskStatus } from "@palmagent/shared";
import { AgentTag, RepoChip, StatusBadge } from "../components/chips";
import { PinkyMessage } from "../components/PinkyMessage";
import { PinkyChatActions } from "../components/PinkyChatActions";
import { Message as ProductMessage } from "./product/Message";
import { ComposerExample, DockExample, MessageExample, PreviewComposer, SessionEntryExample, TaskRowExample } from "./ProductExamples";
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
  const [status, setStatus] = useState<TaskStatus>("running");
  const [isolated, setIsolated] = useState(true);
  return <Example title="Task" usage="Show the project above the title. Pair a colored status indicator with its text label."
    controls={<><Choice label="Status" options={["queued", "running", "awaiting_input", "awaiting_approval", "idle", "failed", "cancelled"]} value={status} change={setStatus} />
      <Flag label="Isolated workspace" value={isolated} change={setIsolated} /></>}
    code={'<RepoChip repo={repo} isolated={isolated} />\n<StatusBadge status={task.status} />'}
    properties={{ repo: "The task’s project.", isolated: "Show the worktree indicator.", status: "Use the task state to resolve both the label and tone." }}>
    <RepoChip repo={spaces.get("design")} isolated={isolated} />
    <Text variant="title">Review the search experience</Text>
    <Inline wrap className="justify-between"><StatusBadge status={status} /><AgentTag agent="codex" /></Inline>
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
  const [answers, setAnswers] = useState<Record<string, QuestionAnswer[]>>({});
  const [drafts, setDrafts] = useState<Record<string, QuestionAnswer[]>>({});
  const [messages, setMessages] = useState<string[]>([]);
  return <Example title="Pinky" usage="Answer either worker in the conversation or send a separate message. Choosing an answer keeps your draft intact."
    code={'<PinkyMessage>\n  <ProductMessage author="assistant" actions={inlineQuestion}>\n    {question}\n  </ProductMessage>\n</PinkyMessage>'}
    properties={{ actions: "Render the question with its message.", draft: "Keep answers by request, separate from the main draft.", busy: "Disable only the pending request." }}>
    <PinkyHeader floating={false} as="h2" title="Pinky" />
    <PinkyChatActions.Provider value={{}}>
      <PinkyMessage><ProductMessage author="assistant">I’ve checked the search results. The last row stays visible.</ProductMessage></PinkyMessage>
      {[{ id: "layout", question: "Which layout should I review?", labels: ["Mobile", "Desktop"] },
        { id: "report", question: "Which report should I prepare?", labels: ["Weekly", "Monthly"] }].map(({ id, question, labels }) => {
        const options = labels.map(label => ({ label }));
        const response = answers[id];
        const actions = response ? response.length ? <InlineResponse answered>
          <InlineOptions options={options} selected={response[0].selected} />
          {response[0].notes && <p className="whitespace-pre-wrap wrap-anywhere">{response[0].notes}</p>}
        </InlineResponse>
          : <Text variant="note" tone="muted">Skipped</Text>
          : <InlineQuestion questions={[{ question, options, multiSelect: id === "layout" }]}
            draft={drafts[id]} change={values => setDrafts(current => ({ ...current, [id]: values }))} busy={false}
            send={values => setAnswers(current => ({ ...current, [id]: values }))} />;
        return <PinkyMessage key={id}><ProductMessage author="assistant" actions={actions}>{question}</ProductMessage></PinkyMessage>;
      })}
      {messages.map((text, index) => <PinkyMessage key={index} self>
        <ProductMessage author="user" pinky>{text}</ProductMessage>
      </PinkyMessage>)}
    </PinkyChatActions.Provider>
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
  const [expanded, expand] = useState(false);
  const [enabled, toggle] = useState(true);
  const [removed, remove] = useState(false);
  const [stale, setStale] = useState(false);
  const [error, fail] = useState(false);
  const [history, update] = useState<RoutineRun[]>(() => [{ id: 1, routineId: "review", firedAt: Date.now(), status: "succeeded" }]);
  const record = (status: RoutineRun["status"]) => {
    update(previous => [{ id: previous.length + 1, routineId: "review", firedAt: Date.now(), status }, ...previous]);
    expand(true);
  };
  const routine: RoutineModel = { id: "review", agent: "codex", repoId: "design", title: "Check navigation",
    kind: "script", script: { command: "pnpm test", timeoutSeconds: 300 }, preset: "daily", schedule: "0 9 * * *",
    prompt: "", permission: "default", enabled, createdAt: history[history.length - 1].firedAt,
    updatedAt: history[0].firedAt, lastRunAt: history[0].firedAt };
  return <Example title="Routine row" usage="Open the schedule and inspect recent runs. Actions only affect this sample."
    controls={<><Flag label="Stale schedule" value={stale} change={setStale} /><Flag label="History error" value={error} change={value => { fail(value); expand(true); }} /></>}
    code={'<RoutineRow {...actions} r={routine} expanded={open} onExpand={expand}>\n  <RoutineHistory {...history} />\n</RoutineRow>'}
    properties={{ expanded: "Open history on demand.", stale: "Wait for fresh schedule data before running.", saving: "Keep the pending state local to the row." }}>
    {removed ? <Button variant="outline" onClick={() => remove(false)}>Restore sample</Button> :
      <SettingsCard><ul><Row r={routine} expanded={expanded} onExpand={expand} saving={false} stale={stale}
        onRun={() => record("running")} onStop={() => record("interrupted")} onDelete={() => remove(true)} onToggle={() => toggle(!enabled)}>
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
