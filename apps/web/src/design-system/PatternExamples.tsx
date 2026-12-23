import { BackButton } from "@/design-system/patterns/BackButton";
import { useDesktop } from "./screens/responsive";
import { useEffect, useRef, useState } from "react";
import { Folder, MessageSquare, Search } from "lucide-react";
import { EmptyState } from "@/components/EmptyState";
import { SettingsAction, SettingsCard } from "@/components/SettingsLayout";
import { NavigationEntry, NavigationList } from "@/design-system/patterns/Navigation";
import { Button } from "@/components/ui/button";
import { FormField } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Sheet, SheetBody, SheetClose, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Choice, Example, Flag, Reference } from "./Example";
import { Preview } from "./Preview";
import { NavigationTarget, NavigationPanel } from "./patterns/NavigationPanel";
import { ListDetail } from "./patterns/ListDetail";
import { FloatingSearch } from "./patterns/FloatingSearch";
import { HeaderTitle, NavigationHeader } from "./patterns/NavigationHeader";
import { CenteredHeader, Page, PageBody } from "./patterns/Page";
import { Status, ActionFeedback } from "./patterns/Feedback";
import { searchCollection, SearchResults } from "./patterns/SearchResults";
import { ViewState } from "./patterns/ViewState";
import { Text } from "./primitives/layout";

const spaces = ["Design library", "Documentation", "Engineering", "Release notes", "Website"];

export function BackExample() {
  const [detail, open] = useState(true);
  const entry = useRef<HTMLButtonElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  function navigate(next: boolean) {
    open(next);
    requestAnimationFrame(() => (next ? back : entry).current?.focus());
  }
  return <Example title="Back button" usage="Scroll the list and return to Spaces. Only a floating page header gives Back a glass surface. Inside menus and sheets the chevron stays flat."
    code={'<NavigationHeader className="flex items-center gap-2">\n  <BackButton aria-label="Back to Spaces" onClick={goBack} />\n  <HeaderTitle><h2>Website</h2></HeaderTitle>\n</NavigationHeader>\n<PageBody>{rows}</PageBody>'}
    properties={{ "aria-label": "Name the destination.", showLabel: "Keep the label visible for a standalone return action." }}>
    {detail ? <div className="flex h-52 flex-col">
      <NavigationHeader className="flex items-center gap-2">
        <BackButton ref={back} aria-label="Back to Spaces" onClick={() => navigate(false)} />
        <HeaderTitle><h2 className="truncate text-sm font-semibold">Website</h2></HeaderTitle>
      </NavigationHeader>
      <PageBody>
        {["Review mobile navigation", "Confirm search behavior", "Update content", "Test keyboard focus", "Check dark mode", "Publish changes"].map(label =>
          <p key={label}>{label}</p>)}
      </PageBody>
    </div> : <NavigationEntry ref={entry} current={false} start={<Folder />} onClick={() => navigate(true)}>Website</NavigationEntry>}
  </Example>;
}

export function PageExample() {
  const [editing, edit] = useState(false);
  const [draft, setDraft] = useState(spaces[0]);
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  function change(open: boolean) {
    edit(open);
    requestAnimationFrame(() => (open ? input : trigger).current?.focus());
  }
  return <Example title="Page layout" usage="Center the heading and let long titles use the space beside the actions. Keep editable panes mounted when moving between sections."
    code={'<Page width="detail">\n  <CenteredHeader leading={back}>{title}</CenteredHeader>\n  <PageBody hidden={!active}>{fields}</PageBody>\n</Page>'}
    properties={{ width: "Detail forms, standard pages, rooms and wide lists.", leading: "Back or Close.", trailing: "Optional page action.", hidden: "Preserve the scroll position and draft of an inactive pane." }}>
    <div className="h-56">
      <Page width="detail">
        <CenteredHeader leading={editing && <BackButton aria-label="Back to Spaces" onClick={() => change(false)} />}>
          <Text asChild variant="heading" className="py-1"><h2>{editing ? "Edit Space" : "Spaces"}</h2></Text>
        </CenteredHeader>
        <PageBody hidden={editing}>
          <SettingsCard>
            <SettingsAction ref={trigger} icon={Folder} onClick={() => change(true)} aria-label="Edit name">
              {draft.trim() || "Untitled Space"}
            </SettingsAction>
          </SettingsCard>
        </PageBody>
        <PageBody hidden={!editing}>
          <FormField label="Space name"><Input ref={input} value={draft} onChange={e => setDraft(e.target.value)} /></FormField>
        </PageBody>
      </Page>
    </div>
  </Example>;
}

export function EntryExample() {
  const [current, select] = useState("Documentation");
  return <Example title="Navigation entry" usage="Use the arrow keys to move focus, then Enter to select a Space. The disabled entry is skipped."
    code={'<NavigationEntry current={selected} start={<Folder />}\n  description={qualifier} onClick={select}>{name}</NavigationEntry>'}
    properties={{ current: "Indicate the open destination even while focus moves.", description: "Add a short qualifier for duplicate names.", end: "Keep status separate from the title." }}>
    <NavigationList>
      {["Documentation", "Archived", "Website"].map(name => <NavigationEntry key={name}
        current={name === current} start={<Folder />} disabled={name === "Archived"} onClick={() => select(name)}
        description={name === "Archived" ? undefined : name}>{name === "Archived" ? name : "Design"}</NavigationEntry>)}
    </NavigationList>
  </Example>;
}

export function PanelExample() {
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  const [current, select] = useState(spaces[0]);
  const [open, show] = useState(true);
  return <Example title="Navigation panel" usage="Select a Space, then close and reopen the panel. The active row stays in view."
    code={'<NavigationTarget.Provider value={target}>\n  <NavigationPanel scrollKey="spaces" activeId={id}>{rows}</NavigationPanel>\n</NavigationTarget.Provider>'}
    properties={{ activeId: "Reveal the current entry within the list.", scrollKey: "Scope scroll position to a list and query.", header: "Keep search above the rows.", footer: "Keep actions reachable below the rows." }}>
    <Button variant="outline" aria-expanded={open} onClick={() => show(!open)}>{open ? "Close panel" : "Open panel"}</Button>
    {open && <div ref={setTarget} className="flex h-40 min-w-0 flex-col" />}
    <NavigationTarget.Provider value={target}>
      <NavigationPanel scrollKey="preview:spaces" activeId={current}>
        {spaces.map(name => <NavigationEntry key={name} current={current === name} start={<Folder />} onClick={() => select(name)}>{name}</NavigationEntry>)}
      </NavigationPanel>
    </NavigationTarget.Provider>
    <output className="text-sm text-muted-foreground">{current}</output>
  </Example>;
}

export function ListDetailExample() {
  const [current, select] = useState(spaces[0]);
  const [showDetail, setShowDetail] = useState(false);
  const split = useDesktop();
  return <Preview title="List and detail" wide>
    <p className="text-sm text-muted-foreground">Choose a Space, then resize the preview. Use Back to return to the selected row.</p>
    <section aria-label="Example" className="flex h-72 min-w-0 overflow-clip rounded-2xl border">
      <ListDetail split={split} selected={showDetail ? current : undefined} backLabel="All Spaces" onBack={() => setShowDetail(false)}
        list={spaces.map(name => <NavigationEntry key={name} current={name === current} start={<Folder />}
          onClick={() => { select(name); setShowDetail(true); }}>{name}</NavigationEntry>)}>
        {({ back, backRef, backLabel, onBack }) => <>
          <CenteredHeader leading={back && <BackButton ref={backRef} aria-label={backLabel} onClick={onBack} />}>
            <Text asChild variant="heading" className="py-1"><h2>{current}</h2></Text>
          </CenteredHeader>
          <PageBody><Text variant="detail" tone="muted">No open tasks</Text></PageBody>
        </>}
      </ListDetail>
    </section>
    <Reference code={'<ListDetail selected={id} list={rows} backLabel="All Spaces" onBack={showList}>\n  {back => <DetailScreen header={<AppBar {...back} title={name} />}>{tasks}</DetailScreen>}\n</ListDetail>'}
      properties={{ selected: "The open detail ID. Clear it on Back.", split: "Set for an inline layout, or omit to use the workspace sidebar.",
        scrollKey: "Restore list position for each query.", children: "Keep a single detail mounted through layout changes." }} />
  </Preview>;
}

const states = ["Loading", "Empty", "No results", "Ready", "Refreshing", "Error", "Refresh failed"] as const;
export function ViewStateExample() {
  const [state, setState] = useState<typeof states[number]>("Refresh failed");
  const [busy, setBusy] = useState(false);
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(() => { setBusy(false); setState("Ready"); }, 1000);
    return () => clearTimeout(timer);
  }, [busy]);
  const hasRows = state === "Ready" || state === "Refreshing" || state === "Refresh failed";
  const filtered = state === "No results";
  const title = filtered ? "No matching tasks" : "No tasks yet";
  return <Example title="View state" usage="Keep saved results available during a failed refresh. Offer a way to recover without leaving the list."
    controls={<><Choice label="State" options={states} value={state} change={value => { setBusy(false); setState(value); }} />
      <Flag label="Compact" value={compact} change={setCompact} /></>}
    code={'<ViewState loaded={data !== undefined} pending={fetching}\n  label="Loading tasks" hasRows={!!rows.length} filtered={!!query}\n  error={error} retry={{ busy: fetching, onRetry }} empty={empty} />\n{rows}'}
    properties={{ loaded: "An empty response is a valid snapshot.", pending: "Use placeholders only for the initial read.", compact: "Fit a sidebar or overlay.", retry: "Keep one recovery control beside the error while retrying.", filtered: "Offer to clear the search when no rows match." }}>
    <ViewState hasRows={hasRows} loaded={state !== "Loading" && state !== "Error"} filtered={filtered}
      pending={busy || state === "Loading" || state === "Refreshing"} label="Loading tasks" refreshLabel="Refreshing tasks" compact={compact}
      errorTitle={state === "Error" ? "Couldn’t load tasks" : undefined}
      error={state === "Error" ? "The server is temporarily unavailable." : state === "Refresh failed" ? "Couldn’t refresh tasks. Showing saved results." : undefined}
      retry={{ busy, pendingLabel: "Retrying…", onRetry: () => setBusy(true) }}
      empty={compact ? <Status>{title}</Status> : <EmptyState icon={filtered ? Search : MessageSquare} title={title}
        action={{ label: filtered ? "Clear search" : "New task", onClick: () => setState("Ready") }} />} />
    {hasRows && <div className="divide-y">{["Review permissions", "Prepare release notes", "Check search results"].map(title =>
      <div className="px-3 py-3 text-sm" key={title}>{title}</div>)}</div>}
  </Example>;
}

export function ActionFeedbackExample() {
  const [value, edit] = useState("develop");
  const [fail, setFail] = useState(true);
  const [state, setState] = useState<"idle" | "saving" | "failed" | "saved">("idle");
  const pending = state === "saving";
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => {
      setState(fail ? "failed" : "saved");
      setFail(false);
    }, 950);
    return () => clearTimeout(timer);
  }, [pending, fail]);
  return <Example title="Action feedback" usage="Save a branch, inspect the retained draft and retry. Edit the field to clear the previous result."
    controls={<Flag label="Fail next save" value={fail} change={setFail} />}
    code={'<Button pending={saving} onClick={save}>Save</Button>\n<ActionFeedback pending={saving} error={error} success={saved && "Saved."} />'}
    properties={{ pending: "Guard the action as soon as it starts.", error: "Keep the message beside the affected control.", success: "Confirm the completed change.", retry: "Supply a callback only for a safe repeat." }}>
    <FormField variant="settings" label="Base branch" disabled={pending}
      action={<Button variant="outline" pending={pending} disabled={!value.trim()} onClick={() => setState("saving")}>Save</Button>}>
      <Input value={value} onChange={event => { edit(event.target.value); setState("idle"); }} />
    </FormField>
    <ActionFeedback pending={pending} error={state === "failed" && "Couldn’t save the branch. Your draft is still here."}
      success={state === "saved" && "Base branch saved."} />
  </Example>;
}

export function FloatingExample() {
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const desktop = useDesktop();
  const tasks = spaces.flatMap(name => ["Review", "Plan", "Update"].map(action => action + " · " + name));
  const field = { inputRef: input, value: query, onChange: setQuery };
  const result = searchCollection(tasks, query, (name, needle) => name.toLocaleLowerCase().includes(needle));
  return <Example title="Floating controls" usage="Scroll the list behind search. Only the ends reserve the measured control height. Resize the viewport to move the same input."
    code={'<FloatingSearch {...search} desktop={desktop}>\n  {scrollableList}\n</FloatingSearch>'}
    properties={{ desktop: "Dock at the top on desktop and the bottom on mobile.", inputRef: "Preserve focus and input during resize.", action: "Optional creation button beside search.", children: "A scroll viewport using the measured dock insets." }}>
    <div className="flex h-72 flex-col">
      <FloatingSearch desktop={desktop} {...field} label="Search tasks" clearLabel="Clear task search" placeholder="Search tasks…">
        <div className="dock-scroll min-h-0 flex-1 overflow-y-auto pt-[var(--dock-top,0px)] pb-[var(--dock-bottom,0px)]" tabIndex={0} role="region" aria-label="Tasks">
          <SearchResults result={result} search={field} loaded pending={false} label="Loading tasks" noMatches="No matching tasks" />
          {result.rows.map(name => <p key={name} className="px-2 py-3 text-sm">{name}</p>)}
        </div>
      </FloatingSearch>
    </div>
  </Example>;
}

export function OverlayPatternExample() {
  const [selected, select] = useState(spaces[0]);
  const [draft, edit] = useState(selected);
  return <Example title="Overlay" usage="Keep the title and actions visible while the choices scroll. Cancel leaves the saved selection unchanged."
    code={'<SheetContent>\n  <SheetHeader>{title}</SheetHeader>\n  <SheetBody>{choices}</SheetBody>\n  <SheetFooter>{cancel}{apply}</SheetFooter>\n</SheetContent>'}
    properties={{ SheetBody: "Give one region ownership of scrolling.", SheetFooter: "Use the same action order in sheets, drawers and dialogs.", SheetClose: "Return keyboard focus to the trigger." }}>
    <Sheet onOpenChange={open => { if (open) edit(selected); }}>
      <SheetTrigger asChild><Button variant="outline">Choose Space</Button></SheetTrigger>
      <SheetContent>
        <SheetHeader><SheetTitle>Choose Space</SheetTitle><SheetDescription>Set the default for new tasks.</SheetDescription></SheetHeader>
        <SheetBody>
          {spaces.map(name => <label className="flex min-h-12 items-center gap-3 text-sm" key={name}>
            <input className="size-4 accent-primary" type="radio" name="space" checked={name === draft} onChange={() => edit(name)} />{name}
          </label>)}
        </SheetBody>
        <SheetFooter>
          <SheetClose asChild><Button variant="outline">Cancel</Button></SheetClose>
          <SheetClose asChild><Button onClick={() => select(draft)}>Apply</Button></SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
    <output className="text-sm">{selected}</output>
  </Example>;
}
