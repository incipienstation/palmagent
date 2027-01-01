import { useEffect, useRef, useState } from "react";
import { statusLabels } from "@/lib/status";
import { Folder, UserRound } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { Example, Flag, Choice } from "./Example";
import { OptionItem, OptionList } from "@/shared/ui/patterns/OptionList";
import { Picker, SearchPicker } from "@/shared/ui/patterns/Picker";
import { SearchField } from "@/shared/ui/search-field";
import { FilterPanel } from "@/shared/ui/patterns/FilterPanel";
import { searchCollection, SearchResults, type SearchFilter } from "@/shared/ui/patterns/SearchResults";

const spaces = ["Mobile", "Web", "Documentation", "Design system", "Release tools", "Infrastructure", "Service", "Playground"];

export function OptionItemExample() {
  const [selected, select] = useState("work");
  const [disabled, disable] = useState(false);
  const [long, expand] = useState(false);
  return <Example title="Option item" usage="Use a short qualifier to distinguish similar names. A check marks the current choice."
    controls={<><Flag label="Disabled" value={disabled} change={disable} /><Flag label="Long label" value={long} change={expand} /></>}
    code={`<OptionList label="Accounts" selection={{ value: selected, onChange: select }}>
  <OptionItem value="work" start={<UserRound />}
    label="${long ? "Product design and accessibility research team" : "Work"}" description="Project team"${disabled ? " disabled" : ""} />
  <OptionItem value="personal" start={<UserRound />} label="Personal" />
</OptionList>`}
    properties={{ selection: "OptionList shares the current value and change handler.", value: "Stable identifier within the list.", start: "Optional icon.", description: "Secondary information.", disabled: "Keep an unavailable choice visible." }}>
    <OptionList label="Accounts" selection={{ value: selected, onChange: select }}>
      <OptionItem value="work" start={<UserRound />} disabled={disabled}
        label={long ? "Product design and accessibility research team" : "Work"} description="Project team" />
      <OptionItem value="personal" start={<UserRound />} label="Personal" />
    </OptionList>
  </Example>;
}

export function OptionListExample() {
  const [value, setValue] = useState("Mobile");
  return <Example title="Option list" usage="Move between choices with the arrow keys. Enter or Space commits the focused option. Unavailable choices are skipped."
    code={'<OptionList label="Spaces" selection={{ value, onChange }}>\n  {rows}\n</OptionList>'}
    properties={{ label: "Accessible list name.", selection: "Keep the committed value separate from keyboard focus.", activeId: "Scroll to a suggestion while the composer keeps focus." }}>
    <OptionList label="Spaces" className="max-h-52 overflow-y-auto overscroll-contain" selection={{ value, onChange: setValue }}>
      <OptionItem label="Mobile" value="Mobile" />
      <OptionItem label="Web" description="Unavailable" value="Web" disabled />
      {spaces.slice(2).map(name => <OptionItem key={name} label={name} value={name} />)}
    </OptionList>
    <output>{value}</output>
  </Example>;
}

export function PickerExample() {
  const [open, show] = useState(false);
  const [value, choose] = useState(spaces[0]);
  return <Example title="Picker" usage="Pick a Space to apply it and return to the trigger. Closing without choosing keeps the current Space."
    code={'<Picker title="Choose a Space" open={open} onOpenChange={show}\n  trigger={trigger} selection={{ value, onChange }}>\n  <OptionList label="Spaces">{rows}</OptionList>\n</Picker>'}
    properties={{ selection: "A choice closes the picker.", trigger: "Restores focus on dismissal.", footer: "Use an explicit action for a staged change." }}>
    <Picker title="Choose a Space" open={open} onOpenChange={show} trigger={<Button variant="outline">Choose a Space</Button>}
      selection={{ value, onChange: choose }}>
      <OptionList label="Spaces">
        {spaces.slice(0, 5).map(name => <OptionItem key={name} start={<Folder />} label={name} value={name} />)}
      </OptionList>
    </Picker>
    <output className="text-sm">{value}</output>
  </Example>;
}

export function SearchPickerExample() {
  const [open, show] = useState(false);
  const [query, search] = useState("");
  const [value, choose] = useState("Web");
  const [state, change] = useState<"Ready" | "Loading" | "Error" | "Empty">("Ready");
  const [retrying, retry] = useState(false);
  useEffect(() => {
    if (!retrying) return;
    const timer = window.setTimeout(() => { change("Ready"); retry(false); }, 900);
    return () => window.clearTimeout(timer);
  }, [retrying]);
  const matches = state === "Empty" || state === "Loading" ? []
    : spaces.filter(name => name.toLowerCase().includes(query.trim().toLowerCase()));
  return <Example title="Search picker" usage="Filter Spaces by name. Simulate a failed refresh to retry with cached results and the same query."
    controls={<Choice label="Request" options={["Ready", "Loading", "Error", "Empty"]} value={state} change={change} />}
    code={'<SearchPicker title="Find a Space" listLabel="Spaces"\n  open={open} onOpenChange={show} trigger={trigger}\n  selection={{ value, onChange }} search={search} results={results}>\n  {rows}\n</SearchPicker>'}
    properties={{ search: "Controlled query, label, placeholder and clear action.", results: "Loading, empty, failure and retry state.", after: "Show a preview or additional fields outside the option list." }}>
    <SearchPicker title="Find a Space" listLabel="Spaces" trigger={<Button variant="outline">Find a Space</Button>}
      open={open} onOpenChange={show} selection={{ value, onChange: choose }}
      search={{ label: "Search Spaces", clearLabel: "Clear search", placeholder: "Search Spaces…", value: query, onChange: search }}
      results={{ loaded: state !== "Loading", pending: state === "Loading" || retrying, label: "Loading Spaces…", hasRows: !!matches.length,
        emptyLabel: state === "Empty" ? "No Spaces yet." : "No matching Spaces.", error: state === "Error" ? "Could not refresh Spaces." : undefined,
        retry: { busy: retrying, onRetry: () => retry(true) } }}>
      {matches.map(name => <OptionItem key={name} start={<Folder />} label={name} value={name} />)}
    </SearchPicker>
    <output>{value}</output>
  </Example>;
}

const tasks = [
  { name: "Review navigation", status: statusLabels.running, space: "Mobile" },
  { name: "Check forms", status: statusLabels.idle, space: "Web" },
  { name: "Update search", status: statusLabels.idle, space: "Mobile" },
];

function FilteredList({ initialQuery = "", initialStatus = "All" }) {
  const trigger = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState(initialQuery);
  const [status, setStatus] = useState(initialStatus);
  const [space, setSpace] = useState("All");
  const filters: SearchFilter<typeof tasks[number]>[] = [];
  if (status !== "All") filters.push({ name: "status", label: status, matches: row => row.status === status, clear: () => setStatus("All") });
  if (space !== "All") filters.push({ name: "Space", label: space, matches: row => row.space === space, clear: () => setSpace("All") });
  const panel = { trigger, filters };
  const search = { inputRef, value: query, onChange: setQuery };
  const result = searchCollection(tasks, query, (row, needle) => row.name.toLocaleLowerCase().includes(needle), panel);
  return <>
    <div className="flex items-center gap-2">
      <SearchField {...search} label="Search tasks" clearLabel="Clear task search" compact className="min-w-0 flex-1" />
      <FilterPanel {...panel} title="Task filters" description="Tasks across your Spaces.">
        <Choice label="Status" options={["All", statusLabels.running, statusLabels.idle]} value={status} change={setStatus} />
        <Choice label="Space" options={["All", "Mobile", "Web"]} value={space} change={setSpace} />
      </FilterPanel>
    </div>
    <div className="-mx-4"><SearchResults loaded pending={false} label="Loading tasks" result={result} search={search}
      noMatches="No matching tasks" summary={count => `${count} of ${tasks.length} tasks`} /></div>
    {result.rows.map(row => <div key={row.name} className="text-sm"><span>{row.name}</span>
      <div className="text-muted-foreground">{row.space} · {row.status}</div>
    </div>)}
  </>;
}

export function FilterPanelExample() {
  return <Example title="Filter panel" usage="Filter the list immediately. Remove individual filters from the results or clear them together."
    code={`<>
  <FilterPanel title="Task filters" description={summary}
    trigger={trigger} filters={filters}>{fields}</FilterPanel>
  <FilterChips trigger={trigger} filters={filters} />
</>`}
    properties={{ filters: "Each active entry supplies a name, label and reset callback.", trigger: "Share the button ref with the chips for focus restoration." }}>
    <FilteredList />
  </Example>;
}

export function SearchResultsExample() {
  return <Example title="Search results" usage="Clear the filter to reveal Check forms. Try a title that doesn’t exist to see when clearing the search helps."
    code={`<>
  <SearchResults result={result} search={field} loaded={loaded}
    pending={pending} label="Loading tasks" noMatches="No matching tasks" />
  {result.rows.map(renderRow)}
</>`}
    properties={{ result: "Call searchCollection(items, query, matches, panel) before filtering or paging.", search: "Reuse the input ref and change handler to restore focus.", compact: "Use a short status in a compact list.", expand: "With compact enabled, offer a wider search using the original text." }}>
    <FilteredList initialQuery="Check forms" initialStatus={statusLabels.running} />
  </Example>;
}
