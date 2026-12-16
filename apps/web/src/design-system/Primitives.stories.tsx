import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { ChevronRight, Folder, Inbox, MessageSquare } from "lucide-react";
import { Switch } from "../components/ui/switch";
import { Divider } from "./primitives/Divider";
import { ToggleGroup, ToggleGroupItem } from "../components/ui/toggle-group";
import { Icon, Inline, Stack, Surface, Text } from "./primitives/layout";
import { Item } from "./primitives/Item";
import { DensityPicker } from "./DensityPicker";
import { Preview } from "./Preview";
import type { Density, iconSize } from "./tokens/foundations";

function Playground() {
  const [density, setDensity] = useState<Density>("default");
  const [details, setDetails] = useState(true);
  const [size, setSize] = useState<keyof typeof iconSize>("row");
  return <Preview title="Layout primitives">
    <DensityPicker value={density} onChange={setDensity} />
    <Inline asChild className="justify-between">
      <label><Text variant="control">Show descriptions</Text><Switch checked={details} onCheckedChange={setDetails} /></label>
    </Inline>
    <Stack asChild>
      <section>
        <Text variant="control" muted>Surface · Item · Divider</Text>
        <Surface density={density}>
          <Item start={<Folder />} label="Workspace" value="3 tasks"
            description={details && "Design tools"} />
          <Divider />
          <Item start={<Inbox />} label="Inbox" value="12 tasks"
            description={details && "Waiting for review"} />
          <Divider />
          <Item start={<MessageSquare />} label="Drafts" value="Saved on this device"
            description={details && "Last edited today"} />
        </Surface>
      </section>
    </Stack>
    <Stack asChild>
      <section>
        <Text variant="control" muted>Stack · Inline · Icon · Text</Text>
        <ToggleGroup type="single" aria-label="Icon size" value={size}
          onValueChange={value => { if (value === "inline" || value === "row" || value === "action") setSize(value); }}>
          <ToggleGroupItem value="inline">Inline</ToggleGroupItem>
          <ToggleGroupItem value="row">Row</ToggleGroupItem>
          <ToggleGroupItem value="action">Action</ToggleGroupItem>
        </ToggleGroup>
        <Surface className="p-4">
          <Inline gap="row">
            <Icon icon={Folder} size={size} />
            <Stack gap="related" className="flex-1">
              <Text variant="control">Project notes</Text>
              <Text variant="detail" muted>Updated today</Text>
            </Stack>
            <Icon icon={ChevronRight} size={size} />
          </Inline>
        </Surface>
      </section>
    </Stack>
  </Preview>;
}

const meta = { title: "PDS/Primitives", parameters: { layout: "fullscreen" } } satisfies Meta;
export default meta;
export const Layout: StoryObj<typeof meta> = { render: () => <Playground /> };
