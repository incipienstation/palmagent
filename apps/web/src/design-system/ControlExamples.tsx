import { useState, type ComponentProps } from "react";
import { Check, Ellipsis, Folder, Plus, Star } from "lucide-react";
import { Button, IconButton } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Textarea } from "../components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { Switch } from "../components/ui/switch";
import { Badge } from "../components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "../components/ui/toggle-group";
import { Dialog, DialogTrigger, DialogContent, DialogTitle, DialogDescription, DialogClose } from "../components/ui/dialog";
import { Drawer, DrawerTrigger, DrawerContent, DrawerHeader, DrawerTitle, DrawerDescription, DrawerFooter, DrawerClose } from "../components/ui/drawer";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "../components/ui/dropdown-menu";
import { Choice, Example, Flag } from "./Example";
import { Item } from "./primitives/Item";
import { Inline, Surface } from "./primitives/layout";
import { DensityPicker } from "./DensityPicker";
import type { Density } from "./tokens/foundations";

const buttonVariants = ["default", "secondary", "outline", "ghost", "destructive", "floating", "link"] as const;
export function ActionExample({ icon = false }: { icon?: boolean }) {
  const [variant, setVariant] = useState<typeof buttonVariants[number]>(icon ? "ghost" : "default");
  const [size, setSize] = useState<"xs" | "sm" | "default" | "lg">("default");
  const [disabled, setDisabled] = useState(false);
  const [count, setCount] = useState(0);
  const [favorite, setFavorite] = useState(false);
  return <Example title={icon ? "IconButton" : "Button"}
    usage={icon ? "Use a familiar glyph for a frequent action. Keep the accessible name stable when toggling." : "Use one filled action per group. Keep secondary actions quieter and label destructive actions explicitly."}
    controls={<>
      <Choice label="Variant" options={buttonVariants} value={variant} change={setVariant} />
      {!icon && <Choice label="Size" options={["xs", "sm", "default", "lg"]} value={size} change={setSize} />}
      <Flag label="Disabled" value={disabled} change={setDisabled} />
    </>}
    code={icon ? `<IconButton aria-label="Favorite" variant="${variant}" aria-pressed={favorite} onClick={toggle}><Star /></IconButton>` :
      `<Button variant="${variant}" size="${size}" onClick={${variant === "destructive" ? "remove" : "save"}}>${variant === "destructive" ? "Remove" : "Save"}</Button>`}
    properties={{ variant: "Default, secondary, outline, ghost, floating, link or destructive. Selected is reserved for persistent selection.",
      ...(icon ? { "aria-label": "Required name for assistive technology.", "aria-pressed": "On or off for a toggle." } :
        { size: "Use default for touch. Reserve compact sizes for dense tools." }),
      disabled: "Prevents activation.", onClick: "Handles pointer and keyboard activation." }}>
    <Inline wrap>
      {icon ? <IconButton aria-label="Favorite" variant={variant} disabled={disabled} aria-pressed={favorite}
        onClick={() => setFavorite(!favorite)}><Star className={favorite ? "fill-current" : ""} /></IconButton>
        : <Button size={size} variant={variant} disabled={disabled} onClick={() => setCount(count + 1)}>
          {variant === "destructive" ? "Remove" : "Save"}
        </Button>}
      <output className="text-sm text-muted-foreground">{icon ? (favorite ? "Favorite" : "Off") : `Activations · ${count}`}</output>
    </Inline>
  </Example>;
}

export function FieldExample({ multiline = false }: { multiline?: boolean }) {
  const [value, setValue] = useState("");
  const [required, setRequired] = useState(false);
  const [disabled, setDisabled] = useState(false);
  const invalid = required && !value.trim() && !disabled;
  const Field = multiline ? Textarea : Input;
  const name = multiline ? "Textarea" : "Input";
  return <Example title={name} usage={multiline ? "Give longer notes their own lines. Preserve line breaks while editing." : "Keep the field label visible when a value replaces its placeholder."}
    controls={<><Flag label="Required" value={required} change={setRequired} /><Flag label="Disabled" value={disabled} change={setDisabled} /></>}
    code={`<${name} id="entry" value={value} onChange={e => setValue(e.target.value)} aria-invalid={invalid} aria-describedby="hint" />`}
    properties={{ value: "Current text.", onChange: "Update the draft on every edit.", required: "Mark a required value.", "aria-invalid": "Pair invalid styling with an explanation.", disabled: "Prevent editing." }}>
    <label htmlFor="entry" className="text-sm font-medium">{multiline ? "Description" : "Task title"}</label>
    <Field id="entry" value={value} required={required} disabled={disabled} aria-invalid={invalid} aria-describedby="hint"
      placeholder={multiline ? "Describe the change" : "Review changes"} onChange={event => setValue(event.target.value)} />
    <p id="hint" className={invalid ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
      {invalid ? "Enter a value to continue." : `${value.length} characters`}
    </p>
  </Example>;
}

export function SelectExample() {
  const [value, setValue] = useState("System");
  const [disabled, setDisabled] = useState(false);
  return <Example title="Select" usage="Choose one option from a list. Keep the current value visible when the list closes."
    controls={<Flag label="Disabled" value={disabled} change={setDisabled} />}
    code={'<Select value={value} onValueChange={setValue}>\n  <SelectTrigger aria-label="Theme"><SelectValue /></SelectTrigger>\n  <SelectContent><SelectItem value="Light">Light</SelectItem></SelectContent>\n</Select>'}
    properties={{ value: "Selected item key.", onValueChange: "Receives the next key.", disabled: "Locks the trigger.", children: "Pair a trigger with a content portal and named items." }}>
    <Select value={value} onValueChange={setValue} disabled={disabled}>
      <SelectTrigger aria-label="Theme preference"><SelectValue /></SelectTrigger>
      <SelectContent>{["System", "Light", "Dark"].map(mode => <SelectItem key={mode} value={mode}>{mode}</SelectItem>)}</SelectContent>
    </Select>
    <output className="text-sm">Preference · {value}</output>
  </Example>;
}

export function SwitchExample() {
  const [checked, setChecked] = useState(true);
  const [disabled, setDisabled] = useState(false);
  return <Example title="Switch" usage="Use for an immediate on or off preference. Let the label activate the same control."
    controls={<Flag label="Disabled" value={disabled} change={setDisabled} />}
    code={'<Switch id="notify" checked={checked} onCheckedChange={setChecked} />'}
    properties={{ checked: "Current boolean value.", onCheckedChange: "Receives the new value.", id: "Connects to the visible label.", disabled: "Prevents changes." }}>
    <Inline className="justify-between"><label htmlFor="notify">Notifications</label>
      <Switch id="notify" checked={checked} onCheckedChange={setChecked} disabled={disabled} />
    </Inline>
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
  return <Example title={single ? "ListItem" : "List"}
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
  const [variant, setVariant] = useState<"segmented" | "floating" | "outline">("segmented");
  return <Example title={tabs ? "Tabs" : "ToggleGroup"}
    usage={tabs ? "Switch between related panels in the same view. Arrow keys move between tabs." : "Choose a display filter. Keep a selection when the active option is pressed again."}
    controls={!tabs && <Choice label="Variant" options={["segmented", "floating", "outline"]} value={variant} change={setVariant} />}
    code={tabs ? '<Tabs value={value} onValueChange={setValue}>\n  <TabsList>{triggers}</TabsList>\n  {panels}\n</Tabs>' :
      `<ToggleGroup type="single" variant="${variant}" value={value} onValueChange={setValue}>{items}</ToggleGroup>`}
    properties={{ value: "Selected option key.", onValueChange: "Receives the next key.", ...(tabs ? { children: "Match each trigger to one content panel." } : { variant: "Segmented, floating, outline or pills.", type: "Single or multiple selection." }) }}>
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
  return <Example title={kind} usage={menu ? "Keep secondary actions close to their trigger." : kind === "Dialog" ?
    "Ask for a focused decision. Closing the panel restores focus to the trigger." : "Show related actions in a bottom sheet on phones and a centered panel on desktop."}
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
