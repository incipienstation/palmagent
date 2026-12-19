import { useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Bell, Folder, ListTodo, MessagesSquare, PanelsTopLeft, Sparkles } from "lucide-react";
import { AppBar } from "@/components/AppShell";
import { DesktopNavigation } from "@/components/DesktopNavigation";
import { QuickNavigation } from "@/components/MobileNavigation";
import { NavigationEntry } from "@/components/NavigationSection";
import { SettingsCard, SettingsSwitchRow } from "@/components/SettingsLayout";
import { Button, IconButton } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { TooltipProvider } from "@/components/ui/tooltip";
import { NavigationGestureProvider } from "@/NavigationGestureProvider";
import { Reference } from "./Example";
import { Preview } from "./Preview";
import { PreviewComposer } from "./ProductExamples";
import { DetailList } from "./patterns/DetailList";
import { ConversationDock, ConversationWelcome } from "./product/ConversationDock";
import { Activity } from "./product/Activity";
import { Message } from "./product/Message";
import { TaskAccountPicker } from "@/components/TaskAccountPicker";
import { TaskDestination } from "./product/TaskDestination";
import { PinkyHeader } from "./product/PinkyHeader";
import { SpaceRow } from "./product/SpaceRow";
import { CollectionGroupHeader, CollectionScreen } from "./screens/CollectionScreen";
import { DetailScreen } from "./screens/DetailScreen";
import { ConversationBody, ConversationScreen, Workspace } from "./screens/Workspace";
import { useDesktop } from "./screens/responsive";

function Screen({ title, summary, children, ...reference }: ComponentProps<typeof Reference> & {
  title: string; summary: string; children: ReactNode;
}) {
  return <Preview title={title} screen>
    <p className="max-w-2xl text-sm text-muted-foreground">{summary}</p>
    <NavigationGestureProvider>
      <TooltipProvider>
        <div className="relative isolate h-[min(65dvh,36rem)] overflow-hidden rounded-2xl border bg-background">
          {children}
        </div>
      </TooltipProvider>
    </NavigationGestureProvider>
    <div className="w-full max-w-3xl"><Reference {...reference} /></div>
  </Preview>;
}

const sections = [
  { id: "tasks", label: "Tasks", icon: ListTodo, entries: ["Review search", "Update notes", "Check release"] },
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
  const name = section.entries[entry] ?? section.entries[0];
  const toggle = useRef<HTMLButtonElement>(null);
  const open = (tab: typeof current) => { select(tab); choose(0); showSettings(false); };
  const list = section.entries.map((label, i) =>
    <NavigationEntry key={label} current={!settings && entry === i} onClick={() => { choose(i); showSettings(false); }}>{label}</NavigationEntry>);
  return <Screen title="Workspace" summary="Switch sections and edit a note. At 768px the shortcuts move to the left rail. Collapse the list to give the editor more space."
    code={'<Workspace desktop={desktop} navigation={navigation}>\n  {screen}\n</Workspace>'}
    properties={{ desktop: "Use the shared window breakpoint.", navigation: "Keep the domain rail available when the secondary list closes.", children: "Preserve the active view across layout changes." }}>
    <Workspace desktop={desktop} navigation={desktop ?
      <DesktopNavigation destinations={sections.map(item => ({ ...item, active: current === item.id, onClick: () => open(item.id) }))}
        logo={<PanelsTopLeft aria-hidden />} expanded={expanded} toggleRef={toggle} settingsRef={null}
        onToggle={() => { expand(!expanded); requestAnimationFrame(() => toggle.current?.focus()); }}
        onSettings={() => showSettings(!settings)}>
        <DetailList>{list}</DetailList>
      </DesktopNavigation> :
      <QuickNavigation current={current} select={open} pinky attention={false} open={settings} onOpen={() => showSettings(!settings)} />}>
      <DetailScreen header={!settings && current === "pinky" ? <PinkyHeader title="Pinky" /> :
        <AppBar title={settings ? "Settings" : section.label} back={settings} onBack={() => showSettings(false)} />}>
        {settings ? <Preferences /> : <>
          {!desktop && <div>{list}</div>}
          <label className="grid gap-2 text-sm font-medium">{name}
            <Textarea placeholder="Write a note…" value={notes[name] ?? ""} onChange={e => edit({ ...notes, [name]: e.target.value })} />
          </label>
        </>}
      </DetailScreen>
    </Workspace>
  </Screen>;
}

const spaces = ["Design", "Documentation", "Research", "Website", "Mobile", "Desktop", "Infrastructure",
  "Illustrations", "Accessibility", "Analytics", "Localization", "Release tools"].map(name => ({
  id: name, name, path: "/projects/" + name.toLowerCase(), vcs: "git" as const, defaultBaseRef: "main", createdAt: 0,
}));

export function CollectionExample() {
  const desktop = useDesktop();
  const input = useRef<HTMLInputElement>(null);
  const [query, search] = useState("");
  const [current, select] = useState("");
  const matches = (space: typeof spaces[number]) => space.name.toLowerCase().includes(query.trim().toLowerCase());
  const groups = [
    { label: "Pinned", rows: spaces.slice(0, 3).filter(matches) },
    { label: "Other Spaces", rows: spaces.slice(3).filter(matches) },
  ].filter(group => group.rows.length);
  return <Screen title="Collection" summary="Scroll through the groups. Each heading stays below the toolbar and, on desktop, the search field."
    code={'<CollectionScreen grouped header={header} desktop={desktop}\n  onRefresh={refresh} {...search}>\n  <section>\n    <CollectionGroupHeader>{heading}</CollectionGroupHeader>\n    {rows}\n  </section>\n</CollectionScreen>'}
    properties={{ header: "Reserve the measured height of the floating controls.", desktop: "Move the same search input above the list.", scrollKey: "Restore the reading position for each filter.", grouped: "Keep rows and their tap targets below the sticky group boundary." }}>
    <CollectionScreen grouped header={<AppBar title="Spaces" />} desktop={desktop} inputRef={input}
      label="Search Spaces" clearLabel="Clear search" placeholder="Search Spaces…" value={query} onChange={search}
      onRefresh={async () => { select(""); }}>
      <div data-pds-density="comfortable" className="px-4">
        {groups.map(({ label, rows }) => <section key={label}>
          <CollectionGroupHeader>
            <h2 className="flex min-h-11 items-center px-2 text-sm font-semibold text-muted-foreground">{label}</h2>
          </CollectionGroupHeader>
          <div className="divide-y">
            {rows.map(space => <SpaceRow key={space.id} repo={space} current={space.id === current}
              qualifier={space.id === current ? space.path : undefined} onSelect={() => select(space.id)} />)}
          </div>
        </section>)}
        {!groups.length && <p role="status" className="py-4 text-sm">No Spaces found</p>}
      </div>
    </CollectionScreen>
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
    code={'<DetailScreen navigation={navigation} header={header}\n  viewportProps={{ ref: viewport }}>\n  {form}\n</DetailScreen>'}
    properties={{ navigation: "Send the selector to the secondary list when docked.", header: "Keep navigation and save actions visible.", viewportProps: "Use the same scroll viewport when switching sections." }}>
    <DetailScreen header={<AppBar title="Routine"><Button disabled={saved || !name.trim() || !prompt.trim()} onClick={() => save(true)}>{saved ? "Saved" : "Save"}</Button></AppBar>}>
      <label className="grid gap-2 text-sm font-medium">Name<Input value={name} onChange={e => { change(e.target.value); save(false); }} /></label>
      <label className="grid gap-2 text-sm font-medium">Instructions<Textarea rows={6} value={prompt} onChange={e => { edit(e.target.value); save(false); }} /></label>
      <Preferences onChange={() => save(false)} />
    </DetailScreen>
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
        </div> : <div role="log" className="dock-scroll min-h-0 flex-1 overflow-y-auto px-4 pt-(--pds-header-height)">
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

function Thread({ side }: { side?: boolean }) {
  const [activity, expand] = useState(false);
  const [draft, edit] = useState("");
  const [messages, send] = useState<string[]>([]);
  const viewport = useRef<HTMLDivElement>(null);
  return <ConversationBody>
    <div ref={viewport} role="log" aria-label={side ? "Side messages" : "Messages"}
      className="dock-scroll min-h-0 flex-1 overflow-y-auto px-4 pt-[calc(var(--pds-header-height)+var(--pds-space-group))] pb-[calc(var(--dock-bottom,0px)+1rem)]">
      {side ? <Message author="assistant">What would you like to check?</Message> : <>
        <Message author="user">What changed in search?</Message>
        <Activity kind="tool" title="Activity · 1 tool" open={activity} onOpenChange={expand}>
          Checked the search layout at phone and desktop widths.
        </Activity>
        <Message author="assistant">The search field stays within reach at the bottom of the phone. On desktop it sits above the results.</Message>
        <Message author="user">Does the last result stay visible?</Message>
        <Message author="assistant">Yes. The list reserves space for the search field, even with larger text.</Message>
      </>}
      {messages.map((text, index) => <Message key={index} author="user">{text}</Message>)}
    </div>
    <ConversationDock floating side={side}>
      <PreviewComposer agent={side ? undefined : "codex"} mode={side ? "Side chat" : "Task"} draft={draft} change={edit} send={text => {
        send([...messages, text]);
        requestAnimationFrame(() => viewport.current?.scrollTo(0, viewport.current.scrollHeight));
      }} />
    </ConversationDock>
  </ConversationBody>;
}

export function ConversationExample() {
  const [open, show] = useState(false);
  const [inbox, showInbox] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const toggle = (next: boolean) => {
    show(next);
    requestAnimationFrame(() => (next ? close : trigger).current?.focus({ preventScroll: true }));
  };
  return <Screen title="Conversation" summary="Open side chat and type a draft in each editor. Both panes fit when the workspace has at least 48rem available."
    code={'<ConversationScreen panel={open ? "chat" : undefined}\n  companion={sideChat}>\n  {header}\n  <ConversationBody>{transcript}{dock}</ConversationBody>\n</ConversationScreen>'}
    properties={{ panel: "Show chat or terminal beside the thread, or alone in a narrow pane.", companion: "Keep both drafts mounted while switching panes.", room: "Use the wider reading column for Pinky." }}>
    {inbox && <DetailScreen header={<AppBar title="Tasks" />}>
      <NavigationEntry current={false} onClick={() => showInbox(false)}>Review search</NavigationEntry>
    </DetailScreen>}
    <div hidden={inbox} className="h-full">
      <ConversationScreen panel={open ? "chat" : undefined} companion={
        <aside aria-label="Side chat" className="flex h-full flex-col">
          <AppBar title="Side chat"><Button ref={close} variant="ghost" onClick={() => toggle(false)}>Close</Button></AppBar>
          <Thread side />
        </aside>}>
        <AppBar title="Review search" conversation onBack={() => { if (open) toggle(false); else showInbox(true); }}>
          <IconButton ref={trigger} aria-label="Side chat" aria-expanded={open} onClick={() => toggle(!open)}><MessagesSquare /></IconButton>
        </AppBar>
        <Thread />
      </ConversationScreen>
    </div>
  </Screen>;
}
