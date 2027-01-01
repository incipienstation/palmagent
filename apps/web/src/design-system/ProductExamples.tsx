import sampleImage from "../../public/icon-192.png?inline";
import { SessionNavigationActions } from "./product/SessionMenu";
import { PinnedNavigation } from "@/components/PinnedNavigation";
import { compareTasks, groupTasks } from "@/lib/task-order";
import { useCallback, useRef, useState, type ReactNode, type RefObject } from "react";
import type { PendingMessage, PinkyReplyTarget, QuestionAnswer, Repo, TaskState, TaskStatus } from "@palmagent/shared";
import { Ellipsis, Mic, Pin, Plus } from "lucide-react";
import { NavigationList } from "@/design-system/patterns/Navigation";
import { ComposerSettings, useSettingsMenu } from "@/components/ComposerSettings";
import type { AgentKind } from "@palmagent/shared";
import { hasDeliveryMenu, SendControl } from "@/components/SendControl";
import { ComposerAction, SkillTrigger } from "@/components/ComposerPrimitives";
import { ReplyMarkdown } from "./product/ReplyMarkdown";
import { Attachment, DraftAttachment, FileAttachment } from "@/design-system/product/Attachment";
import { MessageDelivery, MessageQueue, queueEditControls } from "@/design-system/product/MessageQueue";
import { PinkyMenu } from "./product/PinkyHeader";
import { PinkyMessageSearch } from "./product/PinkyMessageSearch";
import { PinkyReplyPreview } from "./product/PinkyReplyPreview";
import { PinkyMessageRow, pinkyBubbleStyle } from "./product/PinkyMessageRow";
import { Text } from "./primitives/layout";
import { InlineOptions, InlineQuestion, InlineResponse, QuestionCard } from "@/design-system/product/Question";
import { Button, IconButton } from "@/components/ui/button";
import { InputGroupAddon } from "@/components/ui/input-group";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { SendShortcutProvider } from "@/SendShortcutProvider";
import { StoryLink, useChoice, usePreview } from "./Preview";
import { Page } from "./patterns/Page";
import { Choice, Example, Flag } from "./Example";
import { LoadError, Status } from "./patterns/Feedback";
import { SessionRows, type PinnedGroupProps } from "./product/SessionList";
import { TaskRow as Row } from "./product/TaskRow";
import { ComposerField, useComposerLayout } from "./product/ComposerField";
import { isTaskStatus, statusLabels, statusOrder } from "@/lib/status";
import { ContextExample } from "./ProductDetails";
import { ConversationDock as Dock } from "./product/ConversationDock";
import { DraftFailure } from "./product/ConversationFeedback";
import { Message } from "./product/Message";

export const namedSpaces = new Map<string, Repo>(["design", "research"].map(id => [id, {
  id, name: "Workspace", path: `/projects/${id}/workspace`, vcs: "git", defaultBaseRef: "main", createdAt: 0,
}]));

const standardSpaces = ["Design", "Documentation", "Research", "Website", "Mobile", "Desktop", "Infrastructure",
  "Illustrations", "Accessibility", "Analytics", "Localization", "Release tools"].map(name => ({
  id: name, name, path: "/projects/" + name.toLowerCase(), vcs: "git" as const, defaultBaseRef: "main", createdAt: 0,
}));

export const spaces = [...standardSpaces, ...namedSpaces.values()];
export const exampleRepos = new Map(spaces.map(space => [space.id, space]));

export function sampleTask(id: string, title: string, status: TaskStatus, repoId = "Website"): TaskState {
  const time = Date.now() - 120000;
  return { taskId: id, repoId, title, agent: "codex", status, prompt: title, interrupted: false,
    permission: "default", createdAt: time, updatedAt: time, lastActivityAt: time };
}

const taskStates = statusOrder.filter(isTaskStatus);
export type ExampleStatus = typeof taskStates[number];

export function TaskStatusChoice({ value, change }: { value: ExampleStatus; change(status: ExampleStatus): void }) {
  return <Choice label="Status" options={taskStates.map(key => statusLabels[key])} value={statusLabels[value]}
    change={label => change(taskStates.find(key => statusLabels[key] === label)!)} />;
}

export function TaskRowExample() {
  const [status, setStatus] = useState<ExampleStatus>("awaiting_input");
  const [compact, setCompact] = useState(true);
  const [grouped, setGrouped] = useState(false);
  const [long, setLong] = useState(false);
  const [pinned, pin] = useState(false);
  const [result, setResult] = useState("");
  const row = sampleTask("review", long ? "Review how the new navigation behaves on smaller screens with larger text" : "Review search", status === "stopped" ? "idle" : status);
  row.interrupted = status === "stopped";
  if (pinned) row.pinnedAt = 1;
  return <Example title="Task row" usage="Compact rows keep the Space beside the title until large text or a narrow pane needs a second line. Open a task and manage it through separate controls."
    controls={<>
      <TaskStatusChoice value={status} change={setStatus} />
      <Flag label="Compact" value={compact} change={setCompact} />
      <Flag label="Grouped by status" value={grouped} change={setGrouped} />
      <Flag label="Long title" value={long} change={setLong} />
    </>}
    code={'<TaskRow task={task} space={space} compact={compact}\n  onOpen={open} actions={menu} />'}
    properties={{ compact: "Prioritize the task title and keep the action reachable.", hideStatus: "Omit the status already shown by a heading or active filter.", related: "Optional desktop link beside the open button.", actions: "Keep the menu independently focusable." }}>
    <div className="-mx-4"><Row task={row} compact={compact} hideStatus={grouped} space={row.repoId} onOpen={() => setResult("Opened " + row.title)}
      actions={<DropdownMenu>
        <DropdownMenuTrigger asChild><IconButton aria-label="Task actions"><Ellipsis /></IconButton></DropdownMenuTrigger>
        <DropdownMenuContent><DropdownMenuItem onSelect={() => { pin(!pinned); setResult(pinned ? "Unpinned" : "Pinned"); }}>
          <Pin />{pinned ? "Unpin" : "Pin"}
        </DropdownMenuItem></DropdownMenuContent>
      </DropdownMenu>} /></div>
    {result && <output className="text-sm wrap-anywhere">{result}</output>}
  </Example>;
}

// Both examples use the product menus, with writes confined to the sample list.
export function useExampleSessions(initial: () => TaskState[]) {
  const [items, update] = useState(initial);
  const PinnedGroup = useCallback((props: PinnedGroupProps) =>
    <PinnedNavigation {...props} movePin={async (pins, id, target, placement) => {
      const order = pins.map(pin => pin.taskId).filter(key => key !== id);
      order.splice(order.indexOf(target) + Number(placement === "after"), 0, id);
      update(rows => rows.map(row => row.pinnedAt === undefined ? row : { ...row, pinnedAt: order.indexOf(row.taskId) }));
      return true;
    }} />, []);
  const actions = (task: TaskState, subject: string, ordering?: ReactNode) => <SessionNavigationActions task={task} subject={subject} commit={(id, patch) => {
    update(rows => rows.map(row => row.taskId !== id ? row : "hidden" in patch ? { ...row, status: "archived" }
      : "title" in patch ? { ...row, title: patch.title } : { ...row, pinnedAt: patch.pinnedAt ?? undefined }));
  }}>{ordering}</SessionNavigationActions>;
  const groups = groupTasks(items.filter(item => item.status !== "archived"), true);
  groups.pinned.sort(compareTasks);
  return { items, sessions: { ...groups, actions, PinnedGroup, repos: exampleRepos, loading: false } };
}

export function SessionEntryExample() {
  const [drawer, setDrawer] = useState(false);
  const [active, setActive] = useState("notes");
  const { sessions } = useExampleSessions(() => [sampleTask("notes", "Review search", "awaiting_input"), sampleTask("docs", "Review search", "idle", "Documentation"),
    sampleTask("build", "Check release build", "idle"), sampleTask("test", "Test keyboard navigation on narrow screens", "queued"),
    sampleTask("input", "모바일 입력창에서 키보드가 닫히는 문제 재현", "queued"),
    sampleTask("fix", "모바일 입력창에서 키보드가 닫히는 문제 수정", "queued")]);
  return <Example title="Session entry" usage="Open the menu for Review search in Documentation. Check the Space in the archive confirmation, then choose Keep. Pin two sessions to try reordering."
    controls={<Flag label="Mobile drawer" value={drawer} change={setDrawer} />}
    code={'<NavigationList>\n  <SessionEntry task={task} current={selected}\n    detail={detail} actions={menu} onClick={open} />\n</NavigationList>'}
    properties={{ actions: "Keep the menu separately focusable. Show it on touch, hover or focus.", current: "Expose the active page independently of focus.", drawer: "Keep attention icons in the mobile drawer.", pinnedGroup: "Use the dedicated pin group and reorder controls.", repos: "Include the project in the accessible description." }}>
    <NavigationList density={drawer ? "comfortable" : "compact"}>
      <SessionRows {...sessions} drawer={drawer} activeId={active} onNavigate={setActive} limit={Infinity} />
    </NavigationList>
  </Example>;
}

const conversations = { Task: "task", "New task": "new", Pinky: "pinky", "Side chat": "side" } as const;
type Mode = keyof typeof conversations;
const modes = Object.keys(conversations) as Mode[];
type Delivery = "Send" | "Queue";
type Action = Delivery | "Send reply" | "Sending" | "Stop";

function deliveryOptions(mode: Mode) {
  if (hasDeliveryMenu(conversations[mode], "send")) return ["Send", "Queue", "Stop"] as const;
  if (mode === "New task") return ["Send", "Sending"] as const;
  return ["Send", "Sending", "Stop"] as const;
}

// Keep the file with the text when a question replaces the editor or a reply opens.
export function usePreviewDraft(key = 0, sample = false) {
  const [drafts, update] = useState<Record<number, { text: string; file: boolean }>>({});
  const empty = { text: sample ? "긴 문장을 작성하면서 이미지를 첨부하고 설정을 바꿔 보세요. 마지막 줄이 잘 보이나요?\n".repeat(5).trim() : "", file: false };
  const draft = drafts[key] ?? empty;
  const patch = (value: Partial<typeof draft>) => update(current => ({ ...current, [key]: { ...(current[key] ?? empty), ...value } }));
  return { draft: draft.text, file: draft.file, change: (text: string) => patch({ text }), setFile: (file: boolean) => patch({ file }) };
}

export function PreviewComposer({ mode, usage, draft, change, file, setFile, send, action = "Send", changeDelivery, stop, agent = mode === "Task" || mode === "New task" ? "codex" : undefined, blocked, cancelEdit, inputRef }: {
  usage?: ReactNode; file?: boolean; setFile?(value: boolean): void; inputRef?: RefObject<HTMLTextAreaElement | null>;
  cancelEdit?(): void; changeDelivery?(value: Delivery): void;
  mode: Mode; agent?: AgentKind; draft: string; change(value: string): void; send(text: string): void; action?: Action; stop?(): void; blocked?: boolean;
}) {
  const local = useRef<HTMLTextAreaElement>(null);
  const textarea = inputRef ?? local;
  const settingsMenu = useSettingsMenu();
  const [configure, setConfigure] = useState(false);
  const [model, setModel] = useState("Standard");
  const [effort, setEffort] = useState("High");
  const [isolated, isolate] = useState(false);
  const [permission, setPermission] = useState("cli-default");
  const attached = !cancelEdit && !!file && mode !== "Side chat";
  const busy = action === "Sending";
  const hasDraft = !!draft.trim() || attached;
  const layout = useComposerLayout(textarea, { hasDraft, forceExpanded: !!cancelEdit || attached || configure || settingsMenu.open });
  const locked = busy || blocked;
  const editor = cancelEdit && queueEditControls({ busy: !!locked, canSave: hasDraft,
    finish: save => save ? send(draft.trim()) : cancelEdit() });
  const disabled = editor?.sendDisabled ?? (!hasDraft || locked || action === "Stop");
  const submit = () => {
    if (disabled) return;
    if (editor) return send(draft.trim());
    send([draft.trim(), attached && "icon.png"].filter(Boolean).join(" · "));
    change("");
    setFile?.(false);
  };
  const placeholder = { Task: "Message Palmagent…", "New task": "Work with Palmagent", Pinky: "Message Pinky…", "Side chat": "Ask a side question…" };
  return <SendShortcutProvider>
    <ComposerField layout={layout} usage={usage} pending={busy} aria-label="Message composer"
      input={{ textarea, value: draft, "aria-label": "Message", placeholder: action === "Send reply" ? "Write a reply…" : placeholder[mode],
        onChange: e => change(e.target.value), cannotSend: disabled, disabled: locked, onSend: submit, submitOnEnter: !editor }}
      leading={mode !== "Side chat" && <>
        {setFile && !editor && <IconButton aria-label="Attach sample file" disabled={locked} aria-pressed={attached}
          onClick={() => setFile(!file)}><Plus /></IconButton>}
        {agent !== "antigravity" && <SkillTrigger aria-label="Insert sample skill" title="Insert sample skill" disabled={locked}
          onClick={() => { change([draft, "/review "].filter(Boolean).join(" ")); textarea.current?.focus(); }} />}
      </>}
      actions={<>
        {agent && <ComposerSettings menu={settingsMenu} settings={{
          agent, model, effort, permission, onModelChange: setModel, onEffortChange: setEffort, onPermissionChange: setPermission,
          worktree: mode === "New task" ? { checked: isolated, onCheckedChange: isolate } : undefined,
          catalog: { source: "default", models: ["Standard", "Fast"].map(value => ({ value, label: value })),
            effortsByModel: { default: ["default", "Low", "Medium", "High", "Extra High", "Max", "Ultra"].map(value => ({ value, label: value })) } },
        }} expanded={layout.expanded} disabled={locked} settingsReadOnly={editor ? "Settings are retained from the queued message." : undefined}
          configure={configure} setConfigure={setConfigure} textarea={textarea} />}
        {(mode === "Pinky" || agent) && <IconButton aria-label="Insert sample dictation" title="Insert sample dictation" disabled={locked}
          onClick={() => {
            change([draft, "Check whether a longer message wraps above the voice and send buttons."].filter(Boolean).join(" "));
            textarea.current?.focus();
          }}><Mic /></IconButton>}
        {editor ? editor.controls : action === "Stop" ? <ComposerAction intent="stop" aria-label={mode === "Side chat" ? "Stop side response" : "Stop"} onClick={stop} /> :
        changeDelivery && hasDeliveryMenu(conversations[mode], "send") ?
          <SendControl mode={action === "Queue" ? "queue" : "send"} disabled={!!locked} sendDisabled={!!disabled}
            onMode={value => changeDelivery(value === "queue" ? "Queue" : "Send")} onSend={submit} /> :
          <ComposerAction aria-label={mode === "Side chat" ? "Send side question" : action}
            busy={busy} disabled={disabled} onClick={submit} />}
      </>}>
      {editor && <InputGroupAddon align="block-start" className="px-3">{editor.header}</InputGroupAddon>}
      {attached && <InputGroupAddon align="block-start" className="px-3 pt-2 pb-1">
        <div className="min-w-0 py-1">
          <DraftAttachment removeLabel="Remove attachment" disabled={locked} onRemove={() => setFile?.(false)}>
            <Attachment kind="image" draft src={sampleImage} label="icon.png" />
          </DraftAttachment>
        </div>
      </InputGroupAddon>}
    </ComposerField>
  </SendShortcutProvider>;
}

export function ComposerExample() {
  const { update } = usePreview();
  const [mode] = useChoice("mode", modes);
  const options = deliveryOptions(mode);
  const [action, setAction] = useChoice("action", options);
  const draft = usePreviewDraft(modes.indexOf(mode));
  const side = mode === "Side chat";
  const [result, setResult] = useState("");
  const screen = mode === "Pinky" ? "pds-screens--pinky" : mode === "New task" ? "pds-screens--new-task" : "pds-screens--conversation";
  return <Example title="Composer" unframed
    usage={<>Each conversation keeps its own draft.{" "}
      <StoryLink id={screen} args={side ? "side:!true" : undefined} className="min-h-0 underline underline-offset-2">View in context</StoryLink></>}
    controls={<><Choice label="Conversation" options={modes} value={mode}
      change={next => { setResult(""); update({ mode: next, action: "Send" }); }} />
      <Choice label="Action" options={options} value={action} change={value => { setAction(value); setResult(""); }} /></>}
    code={'<ComposerField\n  layout={layout}\n  input={editor}\n  usage={usage}\n  leading={attachments}\n  actions={send}\n/>'}
    properties={{ layout: "Use useComposerLayout for focus and expansion.", input: "Pass a persistent textarea ref and a controlled draft.", usage: "Show session usage above the draft. On short screens the meter fits in the toolbar unless it needs attention.", leading: "Optional attachment controls.", actions: "Send, queue, stop or save an edit." }}>
    <div className={side ? "mx-auto w-full max-w-(--pds-page-companion)" : undefined}>
      <Page width={mode === "Pinky" ? "room" : "standard"}>
        <Dock floating={false} side={side} feedback={result && <output className="text-sm wrap-anywhere">{result}</output>}>
          <PreviewComposer key={mode} mode={mode} usage={mode === "Task" && <ContextExample />} action={action} changeDelivery={setAction} {...draft}
            send={text => setResult((action === "Queue" ? "Queued " : "Sent ") + text)}
            stop={() => { setAction("Send"); setResult("Stopped"); }} />
        </Dock>
      </Page>
    </div>
  </Example>;
}

export function MessageExample() {
  const [attachment, showAttachment] = useState(true);
  const [code, showCode] = useState(true);
  const [long, setLong] = useState(false);
  const [draft, setDraft] = useState(false);
  return <Example title="Message" usage="Group the author’s text with its attachments. Keep code controls and follow-up actions reachable without widening the transcript."
    controls={<><Flag label="Attachment" value={attachment} change={showAttachment} /><Flag label="Code" value={code} change={showCode} />
      <Flag label="Long filename" value={long} change={setLong} /></>}
    code={`<>
  <Message author="user" attachments={files}>{caption}</Message>
  <Message author="assistant" actions={actions}>{response}</Message>
</>`}
    properties={{ author: "Controls alignment and spacing.", attachments: "Resolved file, image or video previews.", photosOnly: "Use a gallery outside the caption bubble.", actions: "Optional actions below a response." }}>
    <div className="min-w-0">
      <Message author="user" attachments={attachment ? [<FileAttachment key="notes" name={long ? "navigation-accessibility-review-and-release-notes.txt" : "notes.txt"} size={2304} />] : undefined}>
        How should we name the selected page?
      </Message>
      <Message author="assistant" actions={<Button className="self-start" size="sm" variant="ghost" onClick={() => setDraft(true)}>Add to draft</Button>}>
        <ReplyMarkdown>{code
          ? 'Use the visible page title.\n\n```ts filename="page.ts"\nconst title = selectedPage.title.trim() || "Untitled page";\n```'
          : "Use the visible page title."}</ReplyMarkdown>
      </Message>
      {draft && <Message author="user" meta="Draft">Use the visible page title.</Message>}
    </div>
  </Example>;
}

function PinkyMessage({ self, children }: { self?: boolean; children: ReactNode }) {
  return <PinkyMessageRow self={self}><div className={pinkyBubbleStyle(self)}>{children}</div></PinkyMessageRow>;
}

const requests = [
  { key: 2, question: "Which layout should I review?", labels: ["Mobile", "Desktop"], multiSelect: true },
  { key: 3, question: "Which report should I prepare?", labels: ["Weekly", "Monthly"], multiSelect: false },
];
const greeting = "I’ve checked the search results. The last row stays visible.";

export function usePinkyPreview(onSend?: () => void) {
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const [messages, send] = useState<string[]>([]);
  const [answers, setAnswers] = useState<Record<number, QuestionAnswer[]>>({});
  const [drafts, setDrafts] = useState<Record<number, QuestionAnswer[]>>({});
  const [target, setTarget] = useState<PinkyReplyTarget>();
  const [open, show] = useState(false);
  const [query, search] = useState("");
  const [failed, fail] = useState(false);
  const draft = usePreviewDraft(target?.key);
  function reply(next?: PinkyReplyTarget) {
    setTarget(next);
    input.current?.focus({ preventScroll: true });
  }
  const rows = [greeting, ...requests.map(r => r.question), ...messages];
  const menu = <>
    <PinkyMenu trigger={trigger} panelOpen={open} onSearch={() => show(true)} />
    {open && <PinkyMessageSearch room="preview" trigger={trigger} onClose={() => { show(false); search(""); }}
      query={query} onSearch={search} failed={failed} retry={() => fail(false)} onReply={!target ? reply : undefined}
      matches={failed ? undefined : rows.map((text, index) => ({
        key: index + 1, role: index <= requests.length ? "assistant" as const : "user" as const,
        text, room: "preview", ts: Date.now() - (rows.length - index) * 60000,
      })).filter(row => row.text.toLowerCase().includes(query.toLowerCase())).reverse()} />}
  </>;
  const thread = <>
    <PinkyMessage><Message author="assistant">{greeting}</Message></PinkyMessage>
    {requests.map(({ key, question, labels, multiSelect }) => {
      const options = labels.map(label => ({ label }));
      const response = answers[key]?.[0];
      const actions = response ? <InlineResponse answered>
        {!!response.selected.length && <InlineOptions options={options} selected={response.selected} />}
        {response.notes && <p className="whitespace-pre-wrap wrap-anywhere">{response.notes}</p>}
      </InlineResponse> : answers[key] ? <Text variant="note" tone="muted">Skipped</Text>
        : <InlineQuestion questions={[{ question, options, multiSelect }]}
          draft={drafts[key]} change={values => setDrafts(current => ({ ...current, [key]: values }))} busy={false}
          reply={() => reply({ key, role: "assistant", text: question })}
          send={values => setAnswers(current => ({ ...current, [key]: values }))} />;
      return <PinkyMessage key={key}><Message author="assistant" actions={actions}>{question}</Message></PinkyMessage>;
    })}
    {messages.map((text, index) => <PinkyMessage key={`sent-${index}`} self>
      <Message author="user" pinky>{text}</Message>
    </PinkyMessage>)}
  </>;
  const composer = <PreviewComposer mode="Pinky" inputRef={input} {...draft} action={target ? "Send reply" : "Send"} send={text => {
    if (target && requests.some(r => r.key === target.key) && !answers[target.key]) {
      setAnswers(current => ({ ...current, [target.key]: [{ question: target.text, selected: [], notes: text }] }));
    } else send(current => [...current, text]);
    setTarget(undefined);
    onSend?.();
  }} />;
  return { menu, thread, composer, failure: <Flag label="Search error" value={failed} change={fail} />,
    reply: target && <PinkyReplyPreview target={target} busy={false} onClose={() => reply()} /> };
}

const sampleQueue: PendingMessage[] = ["Review mobile search", "Check keyboard navigation"].map(text => ({
  id: text, version: 1, mode: "queue", status: "queued", text,
}));

// Only the example data lives here. Each preview owns its queue and edits a
// copy, so cancelling never consumes a message or changes the ordinary draft.
export function useExampleQueue(send: (text: string) => void, initial = sampleQueue, busy = false) {
  // Follow the selected example until the visitor changes the queue.
  const [messages = initial, update] = useState<PendingMessage[]>();
  const [paused, pause] = useState(false);
  const [editing, start] = useState<PendingMessage>();
  const remove = (message: PendingMessage) => update(messages.filter(row => row.id !== message.id));
  const edit = editing && {
    draft: editing.text,
    change: (text: string) => start({ ...editing, text }),
    cancelEdit: () => start(undefined),
    send(text: string) {
      update(messages.map(row => row.id === editing.id ? { ...row, version: row.version + 1, text } : row));
      start(undefined);
    },
  };
  const queue = <MessageQueue queue={{ messages, revision: 1, paused, runId: paused ? null : "example-run" }}
    disabled={busy || !!editing} resumeDisabled={false} onResume={() => pause(false)}
    onDelete={remove} onEdit={start} onSend={message => { remove(message); send(message.text); }} />;
  function reset(rows = sampleQueue, message?: PendingMessage) {
    update(rows);
    start(message);
  }
  function enqueue(text: string) {
    update([...messages, { id: crypto.randomUUID(), version: 1, mode: "queue", status: "queued", text }]);
  }
  return { messages, paused, pause, edit, queue, reset, enqueue };
}

export function QueueExample() {
  const [result, setResult] = useState("");
  const [delivery, setDelivery] = useState<"Queued" | "Rejected" | "Unconfirmed">("Queued");
  const { messages, paused, pause, edit, queue, reset } = useExampleQueue(text => setResult("Sent " + text));
  return <Example title="Message queue" usage="Edit or cancel a waiting message, steer the active run or send now when idle. A delivery receipt stays beside its message so you can check an uncertain result."
    controls={<><Choice label="Delivery" options={["Queued", "Rejected", "Unconfirmed"]} value={delivery}
      change={value => { setDelivery(value); edit?.cancelEdit(); setResult(""); }} />
      <Flag label="Paused" value={paused} change={pause} /></>}
    code={'<MessageQueue queue={queue} disabled={busy} resumeDisabled={blocked}\n  onResume={resume} onEdit={edit} onDelete={remove} onSend={send} />'}
    properties={{ queue: "Only waiting messages belong in the queue.", onEdit: "Edit a copy until saved.", onResume: "Resume a paused queue.", resumeDisabled: "Keep Resume unavailable while the queue cannot accept changes." }}>
    {delivery === "Queued" ? messages.length ? queue
      : <Button variant="outline" onClick={() => { reset(); setResult(""); }}>Reset queue</Button>
      : <div>
        <Message author="user">{sampleQueue[0].text}</Message>
        <MessageDelivery inline message={{ ...sampleQueue[0], status: delivery === "Rejected" ? "rejected" : "unknown",
          error: delivery === "Rejected" ? "This folder is no longer available." : "The connection was interrupted." }}
          paused={false} disabled={false} resumeDisabled onResume={() => pause(false)}
          onDelete={message => { setDelivery("Queued"); reset(sampleQueue, message); }}
          recovery={{ check: () => setDelivery("Rejected"), retry: () => { setResult("Retried delivery"); setDelivery("Queued"); } }} />
      </div>}
    {edit && <PreviewComposer mode="Task" {...edit} />}
    {result && <output className="wrap-anywhere">{result}</output>}
  </Example>;
}

export function DockExample() {
  const [phase, setPhase] = useState<"None" | "Uploading" | "Confirming" | "Retrying" | "Failed">("None");
  const transfer = phase === "None" || phase === "Failed" ? undefined : {
    label: { Uploading: "Uploading 16%", Confirming: "Confirming send…", Retrying: "Waiting for update…" }[phase],
    percent: phase === "Uploading" ? 16 : undefined,
    stopLabel: phase === "Retrying" ? "Stop retrying" : "Stop sending",
    stop: () => setPhase("None"),
  };
  const [question, ask] = useState(false);
  const [replying, reply] = useState(false);
  const draft = usePreviewDraft(replying ? 1 : 0);
  const [result, setResult] = useState("");
  const { messages, queue, edit, reset } = useExampleQueue(setResult, [], !!transfer);
  return <Example title="Conversation dock" usage="Edit a waiting message while keeping a separate draft. Save or cancel to return to it."
    controls={<>
      <Choice label="Transfer" options={["None", "Uploading", "Confirming", "Retrying", "Failed"]} value={phase} change={setPhase} />
      <Flag label="Question" value={question} change={on => { ask(on); if (on) reply(false); }} />
      <Flag label="Queued message" value={messages.length > 0} change={on => reset(on ? sampleQueue.slice(0, 1) : [])} />
      {messages.length > 0 && <Flag label="Multiple messages" value={messages.length > 1}
        change={on => reset(on ? [...messages, ...sampleQueue.filter(row => row.id !== messages[0].id)] : messages.slice(0, 1))} />}
      <Flag label="Pinky reply" value={replying} change={on => { reply(on); if (on) ask(false); }} />
    </>}
    code={'<ConversationDock floating={!question} feedback={notice} transfer={transfer}\n  interaction={question} queue={queue} reply={reply}>\n  {(!question || editing) && <Composer usage={usage} {...props} />}\n</ConversationDock>'}
    properties={{ floating: "Measure the bottom inset for a live conversation.", feedback: "Surface failures.", transfer: "Show one cancellable upload or retry. Keep its temporary message out of the queue until the transfer settles.", interaction: "Keep a blocking question above the queue.", context: "Show the new task destination or session usage for a read-only task.", reply: "Temporarily replace the queue with the reply target." }}>
    <div className="-mx-3 flex min-w-0 flex-col">
      <div className="px-3 pb-[calc(1rem+var(--dock-bottom,0px))]">
        <Message author="assistant">Which screens should we review?</Message>
        {result && <Status>{result}</Status>}
      </div>
      <Dock floating={!question} transfer={transfer}
        feedback={phase === "Failed" && (replying
          ? <LoadError busy={false} onRetry={() => setPhase("Uploading")}>Couldn’t send the last message.</LoadError>
          : <DraftFailure message="Couldn’t send the last message." dismiss={() => setPhase("None")} />)}
        interaction={question && <QuestionCard docked checkpointKey="preview" busy={false}
          onStop={() => ask(false)} usage={<ContextExample />}
          questions={[{ question: "Choose a screen", options: [{ label: "Tasks" }, { label: "Spaces" }] }]}
          onSubmit={(answers, skip) => { ask(false); setResult(skip ? "Skipped" : [...answers[0].selected, answers[0].notes].filter(Boolean).join(", ")); }} />}
        queue={queue}
        reply={replying && <PinkyReplyPreview target={{ key: 1, role: "assistant", text: "Which screens should we review?" }}
          busy={!!transfer} onClose={() => reply(false)} />}>
        {(!question || edit) && <PreviewComposer mode={replying ? "Pinky" : "Task"} usage={!question && !replying && <ContextExample />} {...draft} blocked={!!transfer}
          change={text => { if (!replying && phase === "Failed") setPhase("None"); draft.change(text); }}
          send={text => { setResult(text); reply(false); }} {...edit} />}
      </Dock>
    </div>
  </Example>;
}
