import { useState, type ComponentProps } from "react";
import { Check, Ellipsis, Folder, Plus, Star } from "lucide-react";
import { Button, IconButton } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Textarea } from "../components/ui/textarea";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { FormField } from "../components/ui/field";
import { SettingsCard, SettingsSelectRow, SettingsSwitchRow } from "../components/SettingsLayout";
import { Badge } from "../components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "../components/ui/toggle-group";
import { Dialog, DialogTrigger, DialogContent, DialogTitle, DialogDescription, DialogClose } from "../components/ui/dialog";
import { Drawer, DrawerTrigger, DrawerContent, DrawerHeader, DrawerTitle, DrawerDescription, DrawerFooter, DrawerClose } from "../components/ui/drawer";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "../components/ui/dropdown-menu";
import { useChoice, useFlag } from "./Preview";
import { Choice, Example, Flag } from "./Example";
import { Item } from "./primitives/Item";
import { Inline, Surface, Text } from "./primitives/layout";
import { DensityPicker } from "./DensityPicker";
import type { Density } from "./tokens/foundations";

const buttonVariants = ["default", "secondary", "outline", "ghost", "destructive", "floating", "link"] as const;
const buttonSizes = ["xs", "sm", "default", "lg"] as const;
const buttonShapes = ["control", "pill"] as const;
export function ActionExample({ icon = false }: { icon?: boolean }) {
  const [variant, setVariant] = useChoice("variant", buttonVariants);
  const [size, setSize] = useChoice("size", buttonSizes);
  const [disabled, setDisabled] = useFlag("disabled");
  const [pending, setPending] = useFlag("pending");
  const [shape, setShape] = useChoice("shape", buttonShapes);
  const [count, setCount] = useState(0);
  const [favorite, setFavorite] = useState(false);
  return <Example title={icon ? "IconButton" : "Button"}
    usage={icon ? "Use a familiar glyph for a frequent action. Keep the accessible name stable when toggling." : "Use one filled action per group. Keep secondary actions quieter and label destructive actions explicitly."}
    controls={<>
      <Choice label="Variant" options={buttonVariants} value={variant} change={setVariant} />
      <Choice label="Size" options={buttonSizes} value={size} change={setSize} />
      <Choice label="Shape" options={buttonShapes} value={shape} change={setShape} />
      <Flag label="Disabled" value={disabled} change={setDisabled} />
      <Flag label="Pending" value={pending} change={setPending} />
    </>}
    code={icon ? `<IconButton aria-label="Favorite" variant="${variant}" shape="${shape}" size="${size}"${disabled ? " disabled" : ""}${pending ? " pending" : ""} aria-pressed={favorite} onClick={toggle}><Star /></IconButton>` :
      `<Button variant="${variant}" size="${size}" shape="${shape}"${disabled ? " disabled" : ""}${pending ? " pending" : ""} onClick={${variant === "destructive" ? "remove" : "save"}}>${variant === "destructive" ? "Remove" : "Save"}</Button>`}
    properties={{ variant: "Default, secondary, outline, ghost, floating, link or destructive. Selected is reserved for persistent selection.",
      size: "Use compact sizes for dense tools. Coarse pointers expand to the touch target.",
      shape: "Control for forms and toolbars, pill for rounded actions.",
      ...(icon ? { "aria-label": "Required name for assistive technology.", "aria-pressed": "On or off for a toggle." } : {}),
      pending: "Block repeat input immediately and keep the button width during a request.", disabled: "Prevents activation.", onClick: "Handles pointer and keyboard activation." }}>
    <Inline wrap>
      {icon ? <IconButton aria-label="Favorite" size={size} shape={shape} variant={variant} disabled={disabled} pending={pending} aria-pressed={favorite}
        onClick={() => setFavorite(!favorite)}><Star className={favorite ? "fill-current" : ""} /></IconButton>
        : <Button size={size} shape={shape} variant={variant} disabled={disabled} pending={pending} onClick={() => setCount(count + 1)}>
          {variant === "destructive" ? "Remove" : "Save"}
        </Button>}
      <Text asChild tone="muted" tabular><output>{icon ? (favorite ? "Favorite" : "Off") : `Activations · ${count}`}</output></Text>
    </Inline>
  </Example>;
}

export function FieldExample({ multiline = false }: { multiline?: boolean }) {
  const [value, setValue] = useState("");
  const [required, setRequired] = useState(false);
  const [disabled, setDisabled] = useState(false);
  const invalid = required && !value.trim() && !disabled;
  const [reply, setReply] = useState(false);
  const [settings, setSettings] = useState(false);
  const name = multiline ? "Textarea" : "Input";
  const label = multiline ? "Description" : "Task title";
  const input = { value, required, placeholder: multiline ? "Describe the change" : "Review changes" };
  const content = <FormField label={label} variant={settings ? "settings" : "default"}
    description={`${value.length} characters`} disabled={disabled} error={invalid && "Enter a value to continue."}>
    {multiline ? <Textarea {...input} variant={reply ? "reply" : "default"} rows={reply ? 1 : 3}
      onChange={event => setValue(event.target.value)} /> :
      <Input {...input} onChange={event => setValue(event.target.value)} />}
  </FormField>;
  return <Example title={name} usage={multiline ? "Use a growing reply field for short messages or a resizable area for longer notes." : "Keep the label visible. The field associates feedback with the input as the value changes."}
    controls={<>
      <Flag label="Settings card" value={settings} change={setSettings} />
      {multiline && <Flag label="Short reply" value={reply} change={setReply} />}
      <Flag label="Required" value={required} change={setRequired} />
      <Flag label="Disabled" value={disabled} change={setDisabled} />
    </>}
    code={`${settings ? "<SettingsCard>\n" : ""}<FormField label="${label}"${settings ? ' variant="settings"' : ""}${disabled ? " disabled" : ""} description={hint} error={error}>\n  <${name}${multiline && reply ? ' variant="reply" rows={1}' : ""}${required ? " required" : ""} value={value} onChange={e => setValue(e.target.value)} />\n</FormField>${settings ? "\n</SettingsCard>" : ""}`}
    properties={{ label: "FormField connects the label and control with a stable id.", description: "Helpful context when valid.", error: "Replaces the hint and marks the field invalid.",
      action: "Optional sibling button.", disabled: "Apply to FormField to dim the label and disable the control.", required: "Use native validation on the input.",
      ...(multiline ? { variant: "Reply grows with its content up to a maximum height." } : {}), onChange: "Update the draft on every edit." }}>
    {settings ? <SettingsCard>{content}</SettingsCard> : content}
  </Example>;
}

export function SelectExample() {
  const [value, setValue] = useState("System");
  const [disabled, setDisabled] = useFlag("disabled");
  const [variant, setVariant] = useChoice("variant", ["field", "row", "toolbar"] as const);
  const options = ["System", "Light", "Dark"].map(mode => <SelectItem key={mode} value={mode}>{mode}</SelectItem>);
  const props = { value, onValueChange: setValue, disabled };
  return <Example title="Select" usage="A check marks the saved value. Move the pointer or use arrow keys to explore choices. Escape keeps the current value."
    controls={<>
      <Choice label="Variant" options={["field", "row", "toolbar"]} value={variant} change={setVariant} />
      <Flag label="Disabled" value={disabled} change={setDisabled} />
    </>}
    code={variant === "row" ? `<SettingsCard>\n  <SettingsSelectRow label="Theme preference" value={value} onValueChange={setValue}${disabled ? " disabled" : ""}>{options}</SettingsSelectRow>\n</SettingsCard>` :
      `<Select value={value} onValueChange={setValue}${disabled ? " disabled" : ""}>\n  <SelectTrigger variant="${variant}" aria-label="Theme preference"><SelectValue /></SelectTrigger>\n  <SelectContent><SelectGroup>{options}</SelectGroup></SelectContent>\n</Select>`}
    properties={{ ...(variant === "row" ? { label: "Names the preference in SettingsSelectRow." } :
      { variant: "SelectTrigger uses field by default. Use toolbar for compact controls." }),
      value: "Selected item key.", onValueChange: "Receives the next key.", disabled: "Locks the trigger." }}>
    {variant === "row" ? <SettingsCard><SettingsSelectRow label="Theme preference" {...props}>{options}</SettingsSelectRow></SettingsCard> :
      <Select {...props}>
        <SelectTrigger variant={variant} aria-label="Theme preference"><SelectValue /></SelectTrigger>
        <SelectContent><SelectGroup>{options}</SelectGroup></SelectContent>
      </Select>}
    <Text asChild tone="muted"><output>Preference · {value}</output></Text>
  </Example>;
}

export function SwitchExample() {
  const [checked, setChecked] = useState(true);
  const [disabled, setDisabled] = useState(false);
  const [detail, setDetail] = useState(true);
  const [error, setError] = useState(false);
  const description = "Notify me when a task finishes.";
  const failure = "Could not save. Try again.";
  return <Example title="Switch" usage="Use a single switch for an immediate preference. The entire row activates the same control."
    controls={<>
      <Flag label="Description" value={detail} change={setDetail} />
      <Flag label="Error" value={error} change={setError} />
      <Flag label="Disabled" value={disabled} change={setDisabled} />
    </>}
    code={`<SettingsSwitchRow id="notify" label="Notifications"${detail ? ` description="${description}"` : ""}${error ? ` error="${failure}"` : ""}${disabled ? " disabled" : ""} checked={checked} onCheckedChange={setChecked} />`}
    properties={{ checked: "Current boolean value.", onCheckedChange: "Receives the new value.", id: "Connects the switch to its label.",
      description: "Additional context linked to the switch.", error: "Announce failures without losing the explanation.", disabled: "Prevents changes." }}>
    <SettingsCard><SettingsSwitchRow id="notify" label="Notifications" description={detail && description}
      error={error && failure} checked={checked} onCheckedChange={setChecked} disabled={disabled} /></SettingsCard>
  </Example>;
}

export function BadgeExample() {
  const [variant, setVariant] = useState<NonNullable<ComponentProps<typeof Badge>["variant"]>>("attention");
  const labels = { default: "New", secondary: "Draft", outline: "Preview", attention: "Needs approval", input: "Needs input", destructive: "Failed", ghost: "Optional", link: "Details" };
  return <Example title="Badge" usage="Keep status text short and meaningful without relying on color."
    controls={<Choice label="Variant" options={["default", "secondary", "outline", "attention", "input", "destructive", "ghost"]} value={variant} change={setVariant} />}
    code={`<Badge variant="${variant}">${labels[variant]}</Badge>`}
    properties={{ variant: "Select the emphasis or task status.", children: "A short visible label." }}>
    <Inline wrap><Badge variant={variant}>{labels[variant]}</Badge></Inline>
  </Example>;
}

export function ListExample({ single = false }: { single?: boolean }) {
  const [density, setDensity] = useState<Density>("default");
  const [selected, setSelected] = useState("Design");
  const [details, setDetails] = useState(true);
  return <Example title={single ? "List item example" : "List example"}
    usage={single ? "A list item combines a semantic list element with a button and an Item. Keep sibling actions outside the button." : "Use a native list inside a shared surface. The surface sets the density for every row."}
    controls={<><DensityPicker value={density} onChange={setDensity} /><Flag label="Details" value={details} change={setDetails} /></>}
    code={single ? '<li><Button size="item" variant="ghost"><Item label="Design" /></Button></li>' :
      `<Surface density="${density}" asChild><ul>{rows}</ul></Surface>`}
    properties={single ? { "Button.size": "Item fills the available row.", "Item.description": "Optional supporting text.", "aria-pressed": "Expose selection when toggling." } :
      { density: "Inherits through the list to each Item.", asChild: "Apply the surface directly to the list element." }}>
    <Surface density={density} asChild>
      <ul>{(single ? ["Design"] : ["Design", "Research", "Engineering"]).map(label =>
        <li key={label}><Button size="item" variant={selected === label ? "selected" : "ghost"}
          aria-pressed={selected === label} onClick={() => setSelected(selected === label ? "" : label)}>
          <Item label={label} start={<Folder />} description={details ? "Shared workspace" : undefined}
            end={selected === label && <Check aria-hidden />} />
        </Button></li>)}</ul>
    </Surface>
  </Example>;
}

export function OptionsExample({ tabs = false }: { tabs?: boolean }) {
  const [value, setValue] = useState("Open");
  const [variant, setVariant] = useState<"segmented" | "inline" | "floating" | "outline">("segmented");
  return <Example title={tabs ? "Tabs" : "ToggleGroup"}
    usage={tabs ? "This catalog example switches related panels with the arrow keys. Use ToggleGroup for a filter." : "Choose a display filter. Keep a selection when the active option is pressed again."}
    controls={!tabs && <Choice label="Variant" options={["segmented", "inline", "floating", "outline"]} value={variant} change={setVariant} />}
    code={tabs ? '<Tabs value={value} onValueChange={setValue}>\n  <TabsList>{triggers}</TabsList>\n  {panels}\n</Tabs>' :
      `<ToggleGroup type="single" variant="${variant}" value={value} onValueChange={next => { if (next) setValue(next); }}>{items}</ToggleGroup>`}
    properties={{ value: "Selected option key.", onValueChange: tabs ? "Receives the next key." : "Ignore an empty key to keep a selection.", ...(tabs ? { children: "Match each trigger to one content panel." } : { variant: "Inline for a toolbar, floating for overlays, segmented, outline or pills.", type: "Single or multiple selection." }) }}>
    {tabs ? <Tabs value={value} onValueChange={setValue}>
      <TabsList>{["Open", "Closed"].map(key => <TabsTrigger key={key} value={key}>{key}</TabsTrigger>)}</TabsList>
      <TabsContent value="Open">3 active tasks</TabsContent><TabsContent value="Closed">8 finished tasks</TabsContent>
    </Tabs> : <ToggleGroup type="single" value={value} variant={variant} onValueChange={next => { if (next) setValue(next); }}>
      {["Open", "Closed"].map(key => <ToggleGroupItem key={key} value={key}>{key}</ToggleGroupItem>)}
    </ToggleGroup>}
  </Example>;
}

export function OverlayExample({ kind }: { kind: "Dialog" | "Drawer" | "Menu" }) {
  const [result, setResult] = useState("");
  const menu = kind === "Menu";
  const component = menu ? "DropdownMenu" : kind;
  return <Example title={component} usage={menu ? "Keep secondary actions close to their trigger." : kind === "Dialog" ?
    "Ask for a focused decision. Closing the panel restores focus to the trigger." : "Sheet is an alias for Drawer. A bottom sheet on phones becomes a centered panel on desktop."}
    code={`<${component}>\n  <${component}Trigger asChild>{button}</${component}Trigger>\n  <${component}Content>{content}</${component}Content>\n</${component}>`}
    properties={{ open: "Optional controlled visibility.", onOpenChange: "Respond to opening or dismissal.", children: menu ? "Trigger and menu items inside content." : "Include a title, description and a way to close." }}>
    {menu ? <DropdownMenu>
      <DropdownMenuTrigger asChild><Button variant="outline"><Ellipsis />Actions</Button></DropdownMenuTrigger>
      <DropdownMenuContent>{["Pin", "Archive"].map(action => <DropdownMenuItem key={action} onSelect={() => setResult(action + " selected")}>{action}</DropdownMenuItem>)}</DropdownMenuContent>
    </DropdownMenu> : kind === "Dialog" ? <Dialog>
      <DialogTrigger asChild><Button variant="outline">Open dialog</Button></DialogTrigger>
      <DialogContent>
        <DialogTitle>Save changes?</DialogTitle><DialogDescription>Keep the edited project title.</DialogDescription>
        <DialogClose asChild><Button onClick={() => setResult("Saved")}>Save</Button></DialogClose>
      </DialogContent>
    </Dialog> : <Drawer>
      <DrawerTrigger asChild><Button variant="outline">Open drawer</Button></DrawerTrigger>
      <DrawerContent><DrawerHeader><DrawerTitle>New task</DrawerTitle>
        <DrawerDescription>Start a draft in this workspace.</DrawerDescription></DrawerHeader>
        <DrawerFooter><DrawerClose asChild><Button onClick={() => setResult("Draft created")}><Plus />Create draft</Button></DrawerClose></DrawerFooter>
      </DrawerContent>
    </Drawer>}
    <output className="text-sm">{result}</output>
  </Example>;
}
