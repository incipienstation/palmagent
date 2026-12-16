import type { Meta, StoryObj } from "@storybook/react-vite";
import { useRef, useState } from "react";
import { CircleAlert, MessageSquare, Pin } from "lucide-react";
import { NavigationEntry, NavigationList, NavigationSection } from "../components/NavigationSection";
import { SearchField } from "../components/SearchField";
import { Icon, Inline, Surface, Text } from "./primitives/layout";
import { Preview } from "./Preview";
import { DensityPicker } from "./DensityPicker";
import type { Density } from "./tokens/foundations";

const meta = { title: "PDS/Patterns", parameters: { layout: "fullscreen" } } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const sessions = [
  { id: 1, title: "Review permissions", group: "Needs you" },
  { id: 2, title: "Plan the next release", group: "Pinned" },
  { id: 3, title: "Improve search", group: "Recent tasks", detail: "Web app" },
  { id: 4, title: "Improve search", group: "Recent tasks", detail: "Documentation" },
  { id: 5, title: "Keep keyboard focus after closing the account menu", group: "Recent tasks" },
];

function SidebarExample() {
  const [density, setDensity] = useState<Density>("compact");
  const [active, setActive] = useState(sessions[2]);
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const matches = sessions.filter(row => [row.title, row.detail].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  return <Preview title="Session sidebar">
    <DensityPicker value={density} onChange={setDensity} />
    <Surface className="mx-auto w-full max-w-80 py-3">
      <NavigationList density={density} onCancel={() => { setQuery(""); input.current?.focus(); }}>
        <SearchField inputRef={input} label="Search sessions" placeholder="Search sessions"
          clearLabel="Clear search" compact className="mx-3" value={query} onChange={setQuery} />
        {Array.from(new Set(matches.map(row => row.group)), group =>
          <NavigationSection key={group} title={group}>
            {matches.filter(row => row.group === group).map(row =>
              <NavigationEntry key={row.id} current={row === active} description={row.detail}
                title={row.title} onClick={() => setActive(row)}
                start={group === "Needs you" ? <CircleAlert className="text-warning" /> : <MessageSquare />}
                end={group === "Pinned" && <Icon icon={Pin} size="inline" />}>
                {row.title}
              </NavigationEntry>)}
          </NavigationSection>)}
        {!matches.length && <p role="status" className="px-4 py-3">No matching sessions</p>}
      </NavigationList>
    </Surface>
    <Inline wrap asChild>
      <section aria-label="Current session">
        <Text variant="control" muted>Current session</Text>
        <output><Text variant="detail">{[active.title, active.detail].filter(Boolean).join(" · ")}</Text></output>
      </section>
    </Inline>
  </Preview>;
}

export const Sidebar: Story = { render: () => <SidebarExample /> };
