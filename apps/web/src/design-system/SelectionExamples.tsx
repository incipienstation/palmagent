import { useEffect, useRef, useState } from "react";
import { Folder, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Example, Flag, Choice } from "./Example";
import { OptionGroup, OptionItem, OptionList } from "./patterns/OptionList";
import { Picker, SearchPicker } from "./patterns/Picker";
import { FilterChips, FilterPanel, type ActiveFilter } from "./patterns/FilterPanel";

const spaces = ["Mobile", "Web", "Documentation", "Design system", "Release tools", "Infrastructure", "Service", "Playground"];

export function OptionItemExample() {
  const [selected, select] = useState(true);
  const [disabled, disable] = useState(false);
  const [long, expand] = useState(false);
  return <Example title="Option item" usage="Use a short qualifier to distinguish similar names. A check marks the current choice."
    controls={<><Flag label="Disabled" value={disabled} change={disable} /><Flag label="Long label" value={long} change={expand} /></>}
    code={'<OptionItem value="work" start={<UserRound />}\n  label="Work" description="Project team" disabled={disabled} />'}
    properties={{ value: "Stable identifier within the list.", start: "Optional icon.", description: "Secondary information.", disabled: "Keep an unavailable choice visible." }}>
    <OptionList label="Accounts" selection={{ multiple: true, value: selected ? ["work"] : [], onChange: items => select(!!items.length) }}>
      <OptionItem value="work" start={<UserRound />} disabled={disabled}
        label={long ? "Product design and accessibility research team" : "Work"} description="Project team" />
    </OptionList>
  </Example>;
}

export function OptionListExample() {
  const [value, setValue] = useState("Mobile");
  return <Example title="Option list" usage="Move between groups with the arrow keys. Enter or Space commits the focused option. Unavailable choices are skipped."
    code={'<OptionList label="Spaces" selection={{ value, onChange }}>\n  <OptionGroup label="Pinned">{rows}</OptionGroup>\n</OptionList>'}
    properties={{ label: "Accessible list name.", selection: "Keep the committed value separate from keyboard focus.", activeId: "Scroll to a suggestion while the composer keeps focus." }}>
    <OptionList label="Spaces" className="max-h-52 overflow-y-auto overscroll-contain" selection={{ value, onChange: setValue }}>
      <OptionGroup label="Pinned">
        <OptionItem label="Mobile" value="Mobile" />
        <OptionItem label="Web" description="Unavailable" value="Web" disabled />
      </OptionGroup>
      <OptionGroup label="Recent">
        {spaces.slice(2).map(name => <OptionItem key={name} label={name} value={name} />)}
      </OptionGroup>
    </OptionList>
    <output>{value}</output>
  </Example>;
}

export function PickerExample() {
  const [open, show] = useState(false);
  const [multiple, change] = useState(false);
  const [single, choose] = useState(spaces[0]);
  const [values, setValues] = useState([spaces[0]]);
  return <Example title="Picker" usage="Choose one Space or enable multiple selection. The same choices stay mounted across the desktop breakpoint."
    controls={<Flag label="Multiple selection" value={multiple} change={change} />}
    code={'<Picker title="Choose Spaces" open={open} onOpenChange={show}\n  trigger={trigger} selection={{ multiple: true, value, onChange }}>\n  <OptionList label="Spaces">{rows}</OptionList>\n</Picker>'}
    properties={{ selection: "A single choice closes the picker. Multiple choices apply immediately and Done dismisses the picker.", trigger: "Restores focus on dismissal.", footer: "Use an explicit action for a staged change." }}>
    <Picker title="Choose Spaces" open={open} onOpenChange={show} trigger={<Button variant="outline">Choose Spaces</Button>}
      selection={multiple ? { multiple: true, value: values, onChange: setValues } : { value: single, onChange: choose }}>
      <OptionList label="Spaces">
        {spaces.slice(0, 5).map(name => <OptionItem key={name} start={<Folder />} label={name} value={name} />)}
      </OptionList>
    </Picker>
    <output className="text-sm">{multiple ? values.join(", ") || "None selected" : single}</output>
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
      results={{ loading: state === "Loading" || retrying, loadingLabel: "Loading Spaces…", empty: !matches.length,
        emptyLabel: state === "Empty" ? "No Spaces yet." : "No matching Spaces.", error: state === "Error" ? "Could not refresh Spaces." : undefined,
        onRetry: () => retry(true) }}>
      {matches.map(name => <OptionItem key={name} start={<Folder />} label={name} value={name} />)}
    </SearchPicker>
    <output>{value}</output>
  </Example>;
}

export function FilterPanelExample() {
  const trigger = useRef<HTMLButtonElement>(null);
  const [status, setStatus] = useState("All");
  const [space, setSpace] = useState("All");
  const filters: ActiveFilter[] = [];
  if (status !== "All") filters.push({ name: "status", label: status, clear: () => setStatus("All") });
  if (space !== "All") filters.push({ name: "Space", label: space, clear: () => setSpace("All") });
  const tasks = [["Review navigation", "Running", "Mobile"], ["Check forms", "Idle", "Web"], ["Update search", "Idle", "Mobile"]];
  const matches = tasks.filter(([, s, p]) => (status === "All" || s === status) && (space === "All" || p === space));
  return <Example title="Filter panel" usage="Filter the list immediately. Remove individual filters from the results or clear them together."
    code={'<FilterPanel title="Task filters" description={summary}\n  trigger={trigger} filters={filters}>{fields}</FilterPanel>\n<FilterChips trigger={trigger} filters={filters} />'}
    properties={{ filters: "Each active entry supplies a name, label and reset callback.", trigger: "Share the button ref with the chips for focus restoration." }}>
    <div className="flex items-center justify-between">
      <output>{matches.length} of {tasks.length} tasks</output>
      <FilterPanel trigger={trigger} title="Task filters" description="Tasks across your Spaces." filters={filters}>
        <Choice label="Status" options={["All", "Running", "Idle"]} value={status} change={setStatus} />
        <Choice label="Space" options={["All", "Mobile", "Web"]} value={space} change={setSpace} />
      </FilterPanel>
    </div>
    <FilterChips filters={filters} trigger={trigger} />
    {matches.map(([name, s, p]) => <div key={name} className="text-sm">{name}<div className="text-muted-foreground">{p} · {s}</div></div>)}
    {!matches.length && <p role="status">No matching tasks.</p>}
  </Example>;
}
