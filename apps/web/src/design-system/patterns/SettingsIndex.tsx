import { useRef, useState, type ReactNode } from "react";
import { SearchField } from "@/components/SearchField";
import { SettingsCard, SettingsPanel } from "@/components/SettingsLayout";
import { Text } from "../primitives/layout";

// Keep controls mounted while narrowing the list. Some device preferences
// render nothing when unsupported, so only nonempty rows count as matches.
export function SettingsIndex({ groups }: {
  groups: { label?: string; rows: Record<string, ReactNode> }[];
}) {
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const words = query.trim().toLocaleLowerCase().split(/\s+/);
  return <SettingsPanel aria-label="General settings" className="group/settings w-full">
    <SearchField inputRef={input} label="Search settings" placeholder="Search settings"
      clearLabel="Clear settings search" value={query} onChange={setQuery} />
    {groups.map(({ label, rows }) =>
      <section key={label ?? "actions"} aria-label={label}
        className="hidden min-w-0 has-[[data-match]:not(:empty)]:block">
        {label && <Text asChild variant="control" tone="muted" weight="medium" className="mb-2 px-3"><h3>{label}</h3></Text>}
        <SettingsCard className="rounded-(--pds-radius-large)">
          {Object.entries(rows).map(([terms, control]) => {
            const text = [label, terms].join(" ").toLocaleLowerCase();
            const match = words.every(word => text.includes(word));
            return <div key={terms} hidden={!match} data-match={match || undefined}
              className="min-w-0 empty:hidden [&[data-match]:not(:empty)~[data-match]]:border-t">{control}</div>;
          })}
        </SettingsCard>
      </section>)}
    {query.trim() && <p role="status" className="px-1 text-sm text-muted-foreground group-has-[[data-match]:not(:empty)]/settings:hidden">
      No matching settings
    </p>}
  </SettingsPanel>;
}
