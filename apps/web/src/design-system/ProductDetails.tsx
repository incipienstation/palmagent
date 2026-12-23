import { useEffect, useRef, useState } from "react";
import type { AccountLimits, PendingMessage } from "@palmagent/shared";
import maskableImage from "../../public/icon-512-maskable.png?inline";
import sampleImage from "../../public/icon-192.png?inline";
import { Button } from "@/components/ui/button";
import { Trace } from "@/components/ui/trace";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Choice, Example, Flag } from "./Example";
import { LoadError } from "./patterns/Feedback";
import { Message } from "./product/Message";
import { Activity } from "./product/Activity";
import { Attachment } from "./product/Attachment";
import { ContextIndicator } from "./product/ContextIndicator";
import { ApprovalCard, DecisionActions } from "./product/Decision";
import { MessageQueue, MessageDelivery } from "./product/MessageQueue";
import { QuestionCard } from "./product/Question";

export function QuestionExample() {
  const [multiple, setMultiple] = useState(true);
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState("");
  return <Example title="Question" usage="Select a view, add a note and move between questions. Pinky uses inline replies so other work can continue."
    controls={<><Flag label="Multiple selections" value={multiple} change={value => { setMultiple(value); setAnswer(""); }} />
      <Flag label="Sending answers" value={busy} change={setBusy} /></>}
    code={'<QuestionCard questions={questions} checkpointKey={requestId}\n  busy={sending} onSubmit={submit} />'}
    properties={{ questions: "Keep option labels and request order intact.", checkpointKey: "Use a key unique to the session and request.", onSubmit: "Send the answers or explicitly skip the request." }}>
    <QuestionCard key={String(multiple)} checkpointKey={"example-" + multiple} busy={busy} action={busy ? "answer" : undefined}
      questions={[{ question: "Which views need review?", multiSelect: multiple, options: [
        { label: "Tasks", description: "Check the list and search." }, { label: "Spaces" },
      ] }, { question: "What should we check first?", options: [] }]}
      onSubmit={(answers, skip) => setAnswer(skip ? "Skipped" : answers.flatMap(a => [...a.selected, a.notes]).filter(Boolean).join(" · "))} />
    {answer && <output className="wrap-anywhere">{answer}</output>}
  </Example>;
}

export function DecisionExample() {
  const [kind, setKind] = useState<"Once" | "Turn" | "Start work">("Once");
  const [busy, setBusy] = useState(false);
  const [decision, decide] = useState<"approve" | "deny">();
  return <Example title="Decision" usage="Review exactly what will be allowed. The response only changes this example."
    controls={<><Choice label="Scope" options={["Once", "Turn", "Start work"]} value={kind} change={value => { setKind(value); decide(undefined); }} />
      <Flag label="Submitting" value={busy} change={setBusy} /></>}
    code={'<ApprovalCard request={request} busy={busy} onDecision={decide} />'}
    properties={{ request: "Present the command, reason and permission scope.", busy: "Prevent duplicate decisions.", onDecision: "Only an explicit action can approve or deny." }}>
    {kind === "Start work" || decision ? <>
      <p>{kind === "Start work" ? "Review the task layout" : "List the tracked files"}</p>
      <DecisionActions review={kind === "Start work"} turn={kind === "Turn"} selected={decision && decision === "approve"}
        busy={busy} onDecision={decide} />
    </> : <ApprovalCard request={{ requestId: "preview", tool: kind === "Once" ? "shell" : "permissions",
      input: { command: "git ls-files" }, reason: "Find the task list components." }} busy={busy} onDecision={decide} />}
    {decision && <Button variant="outline" onClick={() => decide(undefined)}>Reset decision</Button>}
  </Example>;
}

export function ActivityExample() {
  const [open, expand] = useState(false);
  const [step, inspect] = useState(false);
  const [state, setState] = useState<"Running" | "Failed" | "Completed">("Running");
  return <Example title="Activity" usage="Expand a group to inspect a step. Its details stay collapsed until opened."
    controls={<Choice label="Step state" options={["Running", "Failed", "Completed"]} value={state} change={setState} />}
    code={'<Activity kind="tool" title={title} open={open} onOpenChange={expand}>\n  {details}\n</Activity>'}
    properties={{ kind: "Tool, reasoning or execution record.", status: "Show active, failed or pending work.", open: "The screen remembers which steps are open." }}>
    <Trace><Activity kind="tool" title="Activity · 1 tool" status={!open && state === "Running" ? "running" : undefined} open={open} onOpenChange={expand}>
      <Trace><Activity kind="tool" title={state + " · Check navigation"} open={step} onOpenChange={inspect}
        status={state === "Running" ? "running" : state === "Failed" ? "error" : undefined}>
        {state === "Failed" ? <LoadError busy={false} onRetry={() => setState("Running")}>Couldn’t load the page.</LoadError>
          : <p role="status">{state === "Running" ? "Checking keyboard focus…" : "All links are reachable."}</p>}
      </Activity></Trace>
    </Activity></Trace>
  </Example>;
}

type Reading = "Ready" | "Low" | "Outdated" | "Checking" | "Unavailable";
export function ContextExample({ reading = "Ready" }: { reading?: Reading }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [now] = useState(Date.now);
  const [compact, setCompact] = useState(false);
  const report: AccountLimits | null = reading === "Checking" || reading === "Unavailable" ? null : {
    agent: "codex", state: "ready", checkedAt: now - (reading === "Outdated" ? 420000 : 0),
    buckets: [{ id: "codex", name: "Codex", primary: { windowMinutes: 10080, usedPercent: reading === "Low" ? 98 : 43, resetsAt: now + 7200000 } }],
  };
  return <ContextIndicator task={{ agent: "codex", contextUsage: { usedTokens: compact ? 9000 : 18000, windowTokens: 100000, updatedAt: now } }}
    report={report} now={now} failed={reading === "Unavailable"} triggerRef={trigger}
    onCompact={() => setCompact(true)} compactReason={compact ? "Context already compacted." : undefined} />;
}

export function IndicatorExample() {
  const [reading, setReading] = useState<Reading>("Ready");
  return <Example title="Context indicator" usage="Open the usage summary to see token counts and account limits. Compact context updates the sample reading."
    controls={<Choice label="Limits" value={reading} change={setReading} options={["Ready", "Low", "Outdated", "Checking", "Unavailable"]} />}
    code={'<ContextIndicator task={task} {...limits}\n  triggerRef={trigger} onCompact={compact} />'}
    properties={{ task: "The current session and its context reading.", report: "Account limits from the same agent.", now: "Time used to calculate stale readings and resets.", onCompact: "Run after closing the sheet and restoring focus." }}>
    <ContextExample key={reading} reading={reading} />
  </Example>;
}

export const sampleQueue: PendingMessage[] = ["Review mobile search", "Check keyboard navigation"].map(text => ({
  id: text, version: 1, mode: "queue", status: "queued", text,
}));

export function QueueExample() {
  const [messages, setMessages] = useState(sampleQueue);
  const [paused, pause] = useState(false);
  const [edit, setEdit] = useState<PendingMessage>();
  const [result, setResult] = useState("");
  const [delivery, setDelivery] = useState<"Queued" | "Rejected" | "Unconfirmed">("Queued");
  const remove = (message: PendingMessage) => setMessages(current => current.filter(m => m.id !== message.id));
  return <Example title="Message queue" usage="Edit or cancel a waiting message, steer the active run or send now when idle. A delivery receipt stays beside its message so you can check an uncertain result."
    controls={<><Choice label="Delivery" options={["Queued", "Rejected", "Unconfirmed"]} value={delivery}
      change={value => { setDelivery(value); setEdit(undefined); setResult(""); }} />
      <Flag label="Paused" value={paused} change={pause} /></>}
    code={'<MessageQueue queue={queue} disabled={busy} resumeDisabled={blocked}\n  onResume={resume} onEdit={edit} onDelete={remove} onSend={send} />'}
    properties={{ queue: "Only waiting messages belong in the queue.", onEdit: "Edit a copy until saved.", onResume: "Resume a paused queue.", recovery: "Pass retry and status checks to MessageDelivery when safe." }}>
    {delivery === "Queued" ? messages.length ? <MessageQueue queue={{ messages, revision: 1, paused, runId: paused ? null : "example-run" }}
      disabled={!!edit} resumeDisabled={false} onResume={() => pause(false)}
      onDelete={remove} onEdit={setEdit} onSend={message => { remove(message); setResult("Sent " + message.text); }} />
      : <Button variant="outline" onClick={() => { setMessages(sampleQueue); setResult(""); }}>Reset queue</Button>
      : <div>
        <Message author="user">{sampleQueue[0].text}</Message>
        <MessageDelivery inline message={{ ...sampleQueue[0], status: delivery === "Rejected" ? "rejected" : "unknown",
          error: delivery === "Rejected" ? "This folder is no longer available." : "The connection was interrupted." }}
          paused={false} disabled={false} resumeDisabled onResume={() => pause(false)}
          onDelete={message => { setDelivery("Queued"); setMessages(sampleQueue); setEdit(message); }}
          recovery={{ check: () => setDelivery("Rejected"), retry: () => { setResult("Retried delivery"); setDelivery("Queued"); } }} />
      </div>}
    {edit && <>
      <Textarea aria-label="Edit message" value={edit.text} onChange={event => setEdit({ ...edit, text: event.target.value })} />
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={() => setEdit(undefined)}>Cancel</Button>
        <Button disabled={!edit.text.trim()} onClick={() => {
          setMessages(messages.map(m => m.id === edit.id ? { ...m, text: edit.text } : m));
          setEdit(undefined);
        }}>Save</Button>
      </div>
    </>}
    {result && <output className="wrap-anywhere">{result}</output>}
  </Example>;
}

const photos = [
  { src: sampleImage, label: "App icon" },
  { src: maskableImage, label: "Maskable icon" },
];

export function AttachmentExample() {
  const [kind, setKind] = useState<"File" | "Image" | "Video">("Image");
  const [draft, setDraft] = useState(false);
  const [long, setLong] = useState(false);
  const [video, setVideo] = useState<string>();
  useEffect(() => () => { if (video) URL.revokeObjectURL(video); }, [video]);
  return <Example title="Attachment" usage="Open either photo and switch images, download the sample text or preview a video locally. Files stay on this device."
    controls={<><Choice label="Type" options={["File", "Image", "Video"]} value={kind} change={setKind} />
      <Flag label="Draft" value={draft} change={setDraft} />
      {kind === "File" && <Flag label="Long filename" value={long} change={setLong} />}</>}
    code={'<Attachment kind="image" src={url} label="Preview" layout="single" />'}
    properties={{ kind: "File, image or video.", draft: "Use compact media in the attachment tray.", gallery: "Move through photos from the same message.", href: "Offer file download only for stored files.", onLoad: "Remeasure the transcript when media loads." }}>
    {kind === "File" ? <Attachment kind="file" name={long ? "navigation-and-keyboard-review-notes.txt" : "notes.txt"}
      size={17} href={draft ? undefined : "data:text/plain,Review%20navigation"} />
      : kind === "Image" ? <div className="grid max-w-xs grid-cols-2 gap-2">
        {photos.map(photo => <Attachment key={photo.label} kind="image" {...photo} layout="tile" gallery={photos} draft={draft} />)}
      </div>
      : <>
        <Input type="file" aria-label="Select a video" accept="video/*" onChange={event => {
          const file = event.target.files?.[0];
          if (file) setVideo(URL.createObjectURL(file));
        }} />
        {video && <Attachment key={video} kind="video" label="Local video" src={video} draft={draft} />}
      </>}
  </Example>;
}
