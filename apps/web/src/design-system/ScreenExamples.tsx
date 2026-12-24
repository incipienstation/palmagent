import { EditForm, EditField, FormActions } from "./patterns/EditForm";
import { useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Bell, Ellipsis, Folder, Pin, ListTodo, MessagesSquare, PanelsTopLeft, Sparkles } from "lucide-react";
import { ConversationLoading } from "@/components/ConversationLoading";
import { HistoryFeedback } from "./product/ConversationFeedback";
import { AppBar } from "@/components/AppShell";
import { DesktopNavigation } from "@/components/DesktopNavigation";
import { QuickNavigation } from "@/components/MobileNavigation";
import { SessionList, SessionRows } from "./product/SessionList";
import { NavigationEntry, NavigationList } from "@/design-system/patterns/Navigation";
import { SettingsCard, SettingsSwitchRow } from "@/components/SettingsLayout";
import { Button, IconButton } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TaskTitleGroup } from "@/components/TaskTitle";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { displayStatus, statusLabels, statusOrder } from "@/lib/status";
import { sessionQualifiers } from "./product/SessionEntry";
import { TaskRow } from "./product/TaskRow";
import { searchCollection, SearchResults } from "./patterns/SearchResults";
import { TaskFilters, useTaskSearch, type TaskFilter } from "./product/TaskFilters";
import { ContextExample, sampleQueue } from "./ProductDetails";
import { MessageQueue } from "./product/MessageQueue";
import { QuestionCard } from "./product/Question";
import { Textarea } from "@/components/ui/textarea";
import { TooltipProvider } from "@/components/ui/tooltip";
import { NavigationGestureProvider } from "@/NavigationGestureProvider";
import { Choice, Flag, Reference } from "./Example";
import { Preview } from "./Preview";
import { PinkyThread, PreviewComposer, sampleTask, useExampleSessions } from "./ProductExamples";
import { DetailList } from "./patterns/DetailList";
import { ConversationDock, ConversationWelcome } from "./product/ConversationDock";
import { Activity } from "./product/Activity";
import { Message } from "./product/Message";
import { MessageIndex, type MessageLink } from "./product/MessageIndex";
import { ReplyMarkdown } from "./product/ReplyMarkdown";
import { TaskAccountPicker } from "@/components/TaskAccountPicker";
import { TaskDestination } from "./product/TaskDestination";
import { PinkyHeader } from "./product/PinkyHeader";
import { SpaceRow } from "./product/SpaceRow";
import { CollectionGroup, CollectionScreen } from "./screens/CollectionScreen";
import { DetailScreen } from "./screens/DetailScreen";
import { ConversationBody, ConversationScreen, Workspace } from "./screens/Workspace";
import { useDesktop } from "@/hooks/useDesktop";

function Screen({ title, summary, children, controls, keyboardPreview, ...reference }: ComponentProps<typeof Reference> & {
  title: string; summary: string; children: ReactNode; controls?: ReactNode; keyboardPreview?: boolean;
}) {
  const [keyboard, setKeyboard] = useState(false);
  return <Preview title={title} screen>
    <p className="max-w-2xl text-sm text-muted-foreground">{summary}</p>
    <NavigationGestureProvider>
      <TooltipProvider>
        {(controls || keyboardPreview) && <section aria-label="Preview controls" className="flex flex-wrap items-center gap-x-5 gap-y-2">
          {controls}
          {keyboardPreview && <Flag label="Keyboard open" value={keyboard} change={setKeyboard} />}
        </section>}
        <div className="relative isolate -mx-4 overflow-hidden border-y bg-background sm:mx-0 sm:rounded-2xl sm:border"
          data-keyboard-open={keyboard ? "" : undefined}
          style={{ height: keyboard ? "min(65dvh, 372px)" : "min(72dvh, 40rem)" }}>
          {children}
        </div>
      </TooltipProvider>
    </NavigationGestureProvider>
    <div className="w-full max-w-3xl"><Reference {...reference} /></div>
  </Preview>;
}

const spaces = ["Design", "Documentation", "Research", "Website", "Mobile", "Desktop", "Infrastructure",
  "Illustrations", "Accessibility", "Analytics", "Localization", "Release tools"].map(name => ({
  id: name, name, path: "/projects/" + name.toLowerCase(), vcs: "git" as const, defaultBaseRef: "main", createdAt: 0,
}));

const exampleRepos = new Map(spaces.map(space => [space.id, space]));

const titles = [
  "주간 배포 점검", "주간 배포 점검",
  "알림 목록에서 확인한 항목을 삭제할 때 확인창 노출 방식 개선",
  "알림 목록에서 확인한 항목을 복구할 때 확인창 노출 방식 개선", "Run the accessibility checks",
  "Fix search after switching spaces", "Read the migration notes", "Check the deployment logs",
  "Review the new file browser", "Add examples to the guide", "Investigate the slow build", "Verify the update",
];

const sections = [
  { id: "tasks", label: "Tasks", icon: ListTodo, entries: titles },
  { id: "pinky", label: "Pinky", icon: Sparkles, entries: ["Daily plan", "Project reminders"] },
  { id: "spaces", label: "Spaces", icon: Folder, entries: ["Design", "Documentation", "Research"] },
] as const;

export function WorkspaceExample() {
  const desktop = useDesktop();
  const [expanded, expand] = useState(true);
  const [current, select] = useState<ComponentProps<typeof QuickNavigation>["current"]>("tasks");
  const [entry, choose] = useState(0);
  const [settings, showSettings] = useState(false);
  const section = sections.find(item => item.id === current) ?? sections[0];
  const [notes, edit] = useState<Record<string, string>>({});
  const noteKey = current + ":" + entry;
  const toggle = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const [query, search] = useState("");
  const { items, sessions } = useExampleSessions(() => titles.map((title, i) => sampleTask(String(i), title,
    i === 1 ? "awaiting_input" : i === 2 ? "running" : i === 4 ? "failed" : "idle", i % 2 ? "Website" : "Documentation")));
  const name = current === "tasks" ? items[entry].title : section.entries[entry] ?? section.entries[0];
  const activeId = settings ? undefined : String(entry);
  const sessionList = <SessionList {...sessions} input={input} query={query} onChange={search} activeId={activeId}
    onCancel={() => editor.current?.focus()} onNavigate={(id, keyboard) => {
      choose(Number(id));
      showSettings(false);
      if (keyboard) requestAnimationFrame(() => editor.current?.focus());
    }} />;
  const open = (tab: typeof current) => { select(tab); choose(0); showSettings(false); };
  const list = section.entries.slice(0, desktop ? undefined : 3).map((label, i) =>
    <NavigationEntry key={label} current={!settings && entry === i} onClick={() => { choose(i); showSettings(false); }}>{label}</NavigationEntry>);
  return <Screen title="Workspace" summary="Write a note, then manage another session from its row menu. Use the arrow keys to move through desktop search results."
    code={'<Workspace desktop={desktop} navigation={navigation}>\n  {screen}\n</Workspace>'}
    properties={{ desktop: "Use the shared window breakpoint.", navigation: "Keep the domain rail available when the secondary list closes.", children: "Preserve the active view across layout changes." }}>
    <Workspace desktop={desktop} navigation={desktop ?
      <DesktopNavigation destinations={sections.map(item => ({ ...item, active: current === item.id, onClick: () => open(item.id) }))}
        logo={<PanelsTopLeft aria-hidden />} expanded={expanded} toggleRef={toggle} settingsRef={null}
        onToggle={() => { expand(!expanded); requestAnimationFrame(() => toggle.current?.focus()); }}
        onSettings={() => showSettings(!settings)}>
        {current === "tasks" ? sessionList : <DetailList>{list}</DetailList>}
      </DesktopNavigation> :
      <QuickNavigation current={current} select={open} pinky attention={false} open={settings} onOpen={() => showSettings(!settings)} />}>
      <DetailScreen header={!settings && current === "pinky" ? <PinkyHeader title="Pinky" /> :
        <AppBar title={settings ? "Settings" : section.label} back={settings} onBack={() => showSettings(false)} />}>
        {settings ? <Preferences /> : <>
          {!desktop && (current === "tasks" ? <NavigationList>
            <SessionRows {...sessions} activeId={activeId} drawer limit={3} onNavigate={id => choose(Number(id))} />
          </NavigationList> : <div>{list}</div>)}
          <label className="grid gap-2 text-sm font-medium">{name}
            <Textarea ref={editor} placeholder="Write a note…" value={notes[noteKey] ?? ""} onChange={e => edit({ ...notes, [noteKey]: e.target.value })} />
          </label>
        </>}
      </DetailScreen>
    </Workspace>
  </Screen>;
}

export function CollectionExample() {
  const desktop = useDesktop();
  const input = useRef<HTMLInputElement>(null);
  const [list, setList] = useState<"Tasks" | "Spaces">("Tasks");
  const [query, search] = useState("");
  const [error, fail] = useState(false);
  const [current, select] = useState("");
  const [group, groupBy] = useState("Space");
  const [items, update] = useState(() => titles.map((title, i) => ({
    ...sampleTask(String(i), title, i % 3 ? "idle" : "running", i % 2 ? "Website" : "Documentation"),
    pinnedAt: i < 4 ? i : undefined,
    interrupted: i === 4,
  })));
  const grouped = list === "Tasks";
  const [status, setStatus] = useState<TaskFilter>("all");
  const field = { inputRef: input, value: query, onChange: search };
  const { result, panel } = useTaskSearch(items, exampleRepos, query, { status, onStatusChange: setStatus });
  const filtered = result.rows;
  const groups = new Map<string, typeof filtered>([["Pinned", []]]);
  if (group === "Status") for (const key of statusOrder) groups.set(statusLabels[key], []);
  for (const task of filtered) {
    const name = task.pinnedAt !== undefined ? "Pinned" :
      group === "Space" ? task.repoId : statusLabels[displayStatus(task)];
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name)!.push(task);
  }
  for (const [name, rows] of groups) if (!rows.length) groups.delete(name);
  const spaceResult = searchCollection(spaces, query, (space, needle) => space.name.toLocaleLowerCase().includes(needle));
  const label = grouped ? "Search tasks" : "Search Spaces";
  const [refreshing, setRefreshing] = useState(false);
  const retry = async () => {
    if (refreshing) return;
    setRefreshing(true);
    await new Promise(resolve => setTimeout(resolve, 900));
    setRefreshing(false);
    fail(false);
  };
  return <Screen title="Collection" keyboardPreview summary="Filter tasks by status and search by title, or search Spaces by name. Try a failed refresh while reading a result."
    controls={<>
      <Choice label="List" options={["Tasks", "Spaces"]} value={list} change={next => { setList(next); search(""); select(""); }} />
      <Flag label="Refresh error" value={error} change={fail} />
    </>}
    code={'<CollectionScreen grouped header={header} desktop={desktop}\n  onRefresh={refresh} {...search}>\n  <SearchResults result={result} search={search} {...state} />\n  <CollectionGroup label={label} count={rows.length}>\n    {rows}\n  </CollectionGroup>\n</CollectionScreen>'}
    properties={{ header: "Reserve the measured height of the floating controls.", desktop: "Move the same search input above the list.", scrollKey: "Restore the reading position for each filter.", grouped: "Reserve space for the sticky heading when moving focus." }}>
    <div className="h-full" hidden={!!current}>
      <CollectionScreen grouped={grouped} header={<AppBar title={list}>
        {grouped && <ToggleGroup type="single" variant="inline" aria-label="Group tasks by" value={group}
          onValueChange={value => { if (value) groupBy(value); }}>
          <ToggleGroupItem value="Status">Status</ToggleGroupItem>
          <ToggleGroupItem value="Space">Space</ToggleGroupItem>
        </ToggleGroup>}
        {grouped && <TaskFilters {...panel} />}
      </AppBar>} desktop={desktop} {...field} label={label} clearLabel={grouped ? "Clear task search" : "Clear Space search"} placeholder={label}
        onRefresh={async () => retry()} scrollKey={JSON.stringify(["preview", list, group, query, status])}>
        <SearchResults loaded pending={refreshing} result={grouped ? result : spaceResult} search={field}
          noMatches={grouped ? "No matching tasks" : "No Spaces found"} filterMiss="No tasks match these filters"
          label="Loading" error={error ? "Couldn’t refresh the list." : undefined} className="mx-2 my-2"
          retry={{ busy: refreshing, onRetry: () => void retry() }} />
        {grouped ? <TaskTitleGroup tasks={filtered}>
          <div className="flex flex-col gap-1 pb-4 md:gap-3">
            {Array.from(groups, ([name, rows]) => {
              const byStatus = name !== "Pinned" && group === "Status";
              const showSpace = name === "Pinned" || byStatus;
              const details = sessionQualifiers(rows, exampleRepos, showSpace);
              return <CollectionGroup key={name} label={name} count={rows.length} statusGroup={byStatus}>
                {rows.map(task => <TaskRow key={task.taskId} task={task} compact={!desktop} groupedByStatus={byStatus}
                  space={details.get(task.taskId) ?? (showSpace ? task.repoId : undefined)} onOpen={() => select(task.prompt)}
                  actions={<DropdownMenu>
                    <DropdownMenuTrigger asChild><IconButton aria-label={["Actions for " + task.prompt, details.get(task.taskId)].filter(Boolean).join(" · ")}><Ellipsis /></IconButton></DropdownMenuTrigger>
                    <DropdownMenuContent><DropdownMenuItem onSelect={() => update(items.map(item => item === task ?
                      { ...item, pinnedAt: item.pinnedAt === undefined ? Date.now() : undefined } : item))}>
                      <Pin />{task.pinnedAt === undefined ? "Pin" : "Unpin"}
                    </DropdownMenuItem></DropdownMenuContent>
                  </DropdownMenu>} />)}
              </CollectionGroup>;
            })}
          </div>
        </TaskTitleGroup> : <div className="px-2 py-2 md:px-4">
          {spaceResult.rows.map(space => <SpaceRow key={space.id} repo={space} onSelect={() => select(space.name)} />)}
        </div>}
      </CollectionScreen>
    </div>
    {current && <ConversationScreen>
      <AppBar title={current} back onBack={() => select("")} />
      <Thread />
    </ConversationScreen>}
  </Screen>;
}

function Preferences({ onChange }: { onChange?(): void }) {
  return <SettingsCard divided>
    <SettingsSwitchRow id="notifications" onCheckedChange={onChange} icon={Bell} label="Notifications" defaultChecked />
    <SettingsSwitchRow id="summary" onCheckedChange={onChange} label="Weekly summary" />
  </SettingsCard>;
}

export function DetailExample() {
  const [name, change] = useState("Review changes");
  const [prompt, edit] = useState("Summarize open reviews and flag any blockers.");
  const [saved, save] = useState(false);
  return <Screen title="Detail" summary="Edit the routine and scroll the form. The action stays in the header and the fields keep a readable width."
    code={'<EditForm className="contents" onSubmit={save}>\n  <DetailScreen header={header}>{fields}</DetailScreen>\n</EditForm>'}
    properties={{ header: "Keep navigation and save actions visible.", viewportProps: "Use the same scroll viewport when switching sections." }}>
    <EditForm className="contents" disabled={saved} onSubmit={() => save(true)}
      errors={{ name: !name.trim() ? "Enter a name." : undefined, instructions: !prompt.trim() ? "Enter instructions." : undefined }}>
      <DetailScreen header={<AppBar title="Routine"><FormActions action={saved ? "Saved" : "Save"} /></AppBar>}>
        <EditField id="name" label="Name"><Input value={name} onChange={e => { change(e.target.value); save(false); }} /></EditField>
        <EditField id="instructions" label="Instructions"><Textarea rows={6} value={prompt} onChange={e => { edit(e.target.value); save(false); }} /></EditField>
        <Preferences onChange={() => save(false)} />
      </DetailScreen>
    </EditForm>
  </Screen>;
}

const accounts = [
  { id: "personal", name: "Personal", agent: "codex", enabled: true, available: true },
  { id: "project", name: "Project", agent: "claude", enabled: true, available: true },
] as const;

export function NewTaskExample() {
  const [space, choose] = useState("Website");
  const [inbox, showInbox] = useState(false);
  const [account, select] = useState<(typeof accounts)[number]>(accounts[0]);
  const [draft, edit] = useState("");
  const [messages, send] = useState<string[]>([]);
  const starting = !messages.length;
  return <Screen title="New task" summary="Attach an image and type a draft. Tap the model while editing to change effort. Tap outside or press Enter to dismiss it safely."
    keyboardPreview controls={<>
      <Button variant="outline" disabled={!!draft} onClick={() => edit("긴 문장을 작성하면서 이미지를 첨부하고 설정을 바꿔 보세요. 마지막 줄이 잘 보이나요?\n".repeat(5).trim())}>Fill sample draft</Button>
    </>}
    code={'<ConversationBody starting={starting}>\n  {transcript}\n  <ConversationDock floating={!starting} context={starting && destination}>\n    {composer}\n  </ConversationDock>\n</ConversationBody>'}
    properties={{ starting: "Group the prompt and editor on desktop until the first message.", context: "Keep the destination beside the editor." }}>
    {inbox ? <DetailScreen header={<AppBar title="Tasks" />}>
      <NavigationEntry current={false} onClick={() => showInbox(false)}>New task</NavigationEntry>
    </DetailScreen> : <ConversationScreen>
      <AppBar title={starting ? "New task" : space} conversation onBack={() => starting ? showInbox(true) : send([])}>
        {!starting && <Button variant="ghost" shape="pill" onClick={() => send([])}>New task</Button>}
      </AppBar>
      <ConversationBody starting={starting}>
        {starting ? <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-4 pt-(--pds-header-height)">
          <ConversationWelcome title="What should we work on?" />
        </div> : <div role="log" className="dock-scroll min-h-0 flex-1 overflow-y-auto px-4 pt-(--pds-header-height) pb-[calc(var(--dock-bottom,0px)+1rem)]">
          {messages.map((text, index) => <Message key={index} author="user">{text}</Message>)}
        </div>}
        <ConversationDock floating={!starting} context={starting && <TaskDestination space={{ value: space, onChange: choose,
          options: ["Website", "Docs"].map(name => ({ value: name, label: name })) }}>
          <TaskAccountPicker settings={{ accounts: [...accounts], defaults: {} }} agent={account.agent} account={account}
            repoId={space} disabled={false} onChoose={agent => select(accounts.find(item => item.agent === agent)!)} />
        </TaskDestination>}>
          <PreviewComposer agent={account.agent} mode={starting ? "New task" : "Task"} draft={draft} change={edit} send={text => send([...messages, text])} />
        </ConversationDock>
      </ConversationBody>
    </ConversationScreen>}
  </Screen>;
}

const replies = ["Table and code", "한국어", "Short reply"] as const;
type Reply = typeof replies[number];

function searchReview(korean: boolean) {
  return [
    korean ? "## 검색 결과를 더 읽기 쉽게 바꿨어요" : "## Mobile search results",
    korean ? "입력창을 화면 아래에 고정하고, 키보드가 올라와도 **마지막 결과까지** 볼 수 있게 여백을 조절했어요."
      : "The field stays at the bottom. The **last result** stays in reach when the keyboard opens.",
    korean ? "| 항목 | 확인 방법 | 결과 |\n| --- | --- | --- |\n| 화면 너비 | `assertViewportLocked` | 통과 |\n| 검색어 | 이전 입력 복원 | 통과 |\n| 키보드 | 마지막 행 선택 | 통과 |"
      : "| Check | Method | Result |\n| --- | --- | --- |\n| Width | `assertViewportLocked` | Passed |\n| Search | Restore query | Passed |\n| Keyboard | Select last row | Passed |",
    korean ? "### 직접 확인하는 방법" : "### Try it",
    korean ? "1. 검색창에 `모바일`을 입력하세요.\n2. 결과를 열고 돌아와 검색어와 스크롤 위치가 그대로인지 확인하세요."
      : "1. Search for `mobile`.\n2. Open a result and go back. Check the search text and reading position.",
    korean ? "> 검색어를 지우면 처음 보던 목록으로 돌아갑니다." : "> Clearing the search restores the original list.",
    korean ? "### 화면 너비 검사" : "### Check the width",
    korean ? "아래 테스트는 문서 전체가 가로로 밀리는 경우를 찾아냅니다." : "This check catches horizontal overflow of the whole document.",
    '```ts filename="viewport.spec.ts"\nconst width = await page.evaluate(() => {\n  const root = document.documentElement;\n  return root.scrollWidth - root.clientWidth;\n});\n\nexpect(width).toBeLessThanOrEqual(1);\n```',
    korean ? "테이블이 긴 경우에는 표 안에서만 좌우로 스크롤할 수 있어요." : "Wide tables scroll inside the reply.",
  ].join("\n\n");
}

function transcriptExample(reply: Reply, layout: boolean): MessageLink[] {
  const ko = reply === "한국어";
  const conversation = layout ? [
    "What happens in split view?", "When both editors fit, they appear side by side. Narrower spaces show one at a time.",
    "How do I get back?", "Use the back button in side chat. Your main draft stays here.",
  ] : [
    ko ? "검색 결과에서 돌아오면 어떻게 되지?" : "Can I return to the results?",
    ko ? "이전 검색어와 목록의 스크롤 위치를 복원합니다." : "The list keeps your search and reading position.",
    ko ? "모바일 검색에서 바뀐 점이랑 테스트 결과를 정리해줘." : "What changed in search?",
    reply === "Short reply" ? "The search field stays within reach at the bottom of the phone. On desktop it sits above the results." : searchReview(ko),
  ];
  return conversation.map((text, i) => ({ key: String(i), text, author: i % 2 ? "assistant" : "user" }));
}

const historyStates = ["Ready", "Loading", "Failed", "Offline", "Loading earlier", "Earlier failed"] as const;
type HistoryState = typeof historyStates[number];
const dockStates = ["Normal", "Queue", "Question", "Question and queue", "Low limit"] as const;
type DockState = typeof dockStates[number];

// Put insets inside the scrolling content. The viewport itself must be
// able to shrink to the header when a question needs all remaining space.
function PreviewLog({ children, ...props }: ComponentProps<"div">) {
  return <div {...props} role="log" className="dock-scroll min-h-0 flex-1 overflow-y-auto">
    <div className="px-4 pt-[calc(var(--pds-header-height)+var(--pds-space-group))] pb-[calc(var(--dock-bottom,0px)+1rem)]">
      {children}
    </div>
  </div>;
}

function Thread({ side, layout = false, reply = "Short reply", dock = "Normal", changeDock, header, history = "Ready", retry }: {
  history?: HistoryState; retry?(): void;
  dock?: DockState; changeDock?(next: DockState): void;
  side?: boolean; layout?: boolean; reply?: Reply; header?: (index: ReactNode) => ReactNode;
}) {
  const korean = reply === "한국어";
  const [queue, updateQueue] = useState(sampleQueue);
  const [editing, setEditing] = useState(false);
  const asking = dock === "Question" || dock === "Question and queue";
  const showQueue = dock === "Question and queue" || dock === "Queue";
  const finish = () => changeDock?.(showQueue ? "Queue" : "Normal");
  const remove = (id: string) => updateQueue(items => items.filter(item => item.id !== id));
  const [activity, expand] = useState(false);
  const [draft, edit] = useState("");
  const [messages, send] = useState<string[]>([]);
  const viewport = useRef<HTMLDivElement>(null);
  const noHistory = history === "Loading" || history === "Failed" || history === "Offline";
  const rows: MessageLink[] = [
    ...noHistory ? [] : side ? [{ key: "start", text: "What would you like to check?", author: "assistant" as const }] : transcriptExample(reply, layout),
    ...messages.map((text, i) => ({ key: "sent-" + i, author: "user" as const, text })),
  ];
  function submit(text: string) {
    send(current => [...current, text]);
    requestAnimationFrame(() => viewport.current?.scrollTo(0, viewport.current.scrollHeight));
  }
  function jump(key: string) {
    const el = viewport.current;
    const row = el?.querySelector<HTMLElement>(`[data-row-key="${key}"]`);
    if (el && row?.parentElement) el.scrollTop += row.getBoundingClientRect().top - el.getBoundingClientRect().top - parseFloat(getComputedStyle(row.parentElement).paddingTop);
  }
  return <>{header?.(<MessageIndex messages={() => rows} onJump={jump} />)}
  <ConversationBody>
    <PreviewLog ref={viewport} lang={korean ? "ko" : "en"} aria-label={side ? "Side messages" : "Messages"}>
      {history === "Loading" ? <ConversationLoading compact /> : history !== "Ready" &&
        <HistoryFeedback initial={noHistory} paused={history === "Offline"} retry={retry}
          error={history === "Failed" || history === "Earlier failed" ? "The server is temporarily unavailable." : undefined} />}
      {rows.map(({ key, author, text }) => <div key={key} data-row-key={key} className="flow-root">
        {key === "3" && <Activity kind="tool" title="Activity · 1 tool" open={activity} onOpenChange={expand}>
          Checked the search layout at phone and desktop widths.
        </Activity>}
        {author === "assistant" ? <Message author="assistant"><ReplyMarkdown>{text}</ReplyMarkdown></Message>
          : <Message author="user">{text}</Message>}
      </div>)}
    </PreviewLog>
    <ConversationDock floating={!asking} side={side}
      interaction={asking && <QuestionCard docked checkpointKey={layout ? "layout-review" : "search-review"} busy={false}
        usage={<ContextExample />} onStop={finish}
        questions={[{ question: "Which layout should I check first?", options: [
          { label: "Mobile", description: "Check narrow screens with the keyboard open." },
          { label: "Desktop", description: "Keep the selected task visible in the sidebar." },
          { label: "Both", description: "Compare drafts across layout changes." },
        ] }]}
        onSubmit={(answers, skip) => {
          finish();
          submit(skip ? "Skipped" : [...answers[0].selected, answers[0].notes].filter(Boolean).join(" "));
        }} />}
      queue={showQueue && <MessageQueue queue={{ messages: queue, paused: false, revision: 1, runId: null }}
        disabled={false} resumeDisabled={false} onResume={() => {}}
        onDelete={message => remove(message.id)} onSend={message => { remove(message.id); submit(message.text); }}
        onEdit={message => { setEditing(true); remove(message.id); edit([draft, message.text].filter(Boolean).join("\n")); }} />}
      context={!asking && !side && <ContextExample reading={dock === "Low limit" ? "Low" : "Ready"} />}>
      {(!asking || editing) && <PreviewComposer agent={side ? undefined : "codex"} mode={side ? "Side chat" : "Task"}
        draft={draft} change={edit} send={text => { submit(text); setEditing(false); }} />}
    </ConversationDock>
  </ConversationBody></>;
}

const sessions = ["Search", "Layout"] as const;

export function ConversationExample() {
  const [history, setHistory] = useState<HistoryState>("Ready");
  const [dock, changeDock] = useState<DockState>("Normal");
  const [session, switchSession] = useState<typeof sessions[number]>("Search");
  const [reply, setReply] = useState<Reply>("Table and code");
  const [open, show] = useState(false);
  const [inbox, showInbox] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const toggle = (next: boolean) => {
    show(next);
    requestAnimationFrame(() => (next ? close : trigger).current?.focus({ preventScroll: true }));
  };
  return <Screen title="Conversation" summary="Type a draft, then change History. Retry a failed read and check that your message stays in the editor."
    keyboardPreview controls={<>
      <Choice label="Session" options={sessions} value={session} change={switchSession} />
      <Choice label="History" options={historyStates} value={history} change={setHistory} />
      <Choice label="Reply" options={replies} value={reply} change={setReply} />
      <Choice label="Dock" options={dockStates} value={dock} change={changeDock} />
    </>}
    code={'<ConversationScreen panel={open ? "chat" : undefined}\n  companion={sideChat}>\n  {header}\n  <ConversationBody>{transcript}{dock}</ConversationBody>\n</ConversationScreen>'}
    properties={{ panel: "Show chat or terminal beside the thread, or alone in a narrow pane.", companion: "Keep both drafts mounted while switching panes.", room: "Use the wider reading column for Pinky." }}>
    {inbox && <DetailScreen header={<AppBar title="Tasks" />}>
      <NavigationEntry current={false} onClick={() => showInbox(false)}>Review search</NavigationEntry>
    </DetailScreen>}
    {sessions.map(name => <div key={name} hidden={inbox || session !== name} className="h-full">
      <ConversationScreen panel={open ? "chat" : undefined} companion={
        <aside aria-label="Side chat" className="flex h-full flex-col">
          <AppBar title="Side chat"><Button ref={session === name ? close : undefined} variant="ghost" onClick={() => toggle(false)}>Close</Button></AppBar>
          <Thread side />
        </aside>}>
        <Thread history={history} retry={() => setHistory("Ready")} reply={reply} dock={dock} changeDock={changeDock} layout={name === "Layout"} header={index => <AppBar title={name === "Search" ? "Review search" : "Review layout"} conversation showDesktopTitle onBack={() => { if (open) toggle(false); else showInbox(true); }}>
          {index}
          <IconButton ref={session === name ? trigger : undefined} aria-label="Side chat" aria-expanded={open} onClick={() => toggle(!open)}><MessagesSquare /></IconButton>
        </AppBar>} />
      </ConversationScreen>
    </div>)}
  </Screen>;
}

export function PinkyScreenExample() {
  const [draft, edit] = useState("");
  const [messages, send] = useState<string[]>([]);
  const viewport = useRef<HTMLDivElement>(null);
  return <Screen title="Pinky" keyboardPreview summary="Answer an inline question while drafting a separate message. Each answer stays with its request."
    code={'<ConversationScreen room>\n  <PinkyHeader title="Pinky" />\n  <ConversationBody>{messages}{dock}</ConversationBody>\n</ConversationScreen>'}
    properties={{ room: "Use the room reading width.", messages: "Place questions and replies in the transcript.", dock: "Keep the composer available while questions are open." }}>
    <ConversationScreen room>
      <PinkyHeader title="Pinky" />
      <ConversationBody>
        <PreviewLog ref={viewport} aria-label="Pinky messages">
          <PinkyThread messages={messages} />
        </PreviewLog>
        <ConversationDock floating>
          <PreviewComposer mode="Pinky" draft={draft} change={edit} send={text => {
            send(current => [...current, text]);
            requestAnimationFrame(() => viewport.current?.scrollTo(0, viewport.current.scrollHeight));
          }} />
        </ConversationDock>
      </ConversationBody>
    </ConversationScreen>
  </Screen>;
}
