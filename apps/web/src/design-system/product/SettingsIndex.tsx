import { useRef, useState, type ReactNode } from "react";
import { cn } from "@/shared/lib/utils";
import { SearchField } from "@/shared/ui/search-field";
import { SettingsCard, SettingsGroup, SettingsPanel, SettingsRow } from "@/components/SettingsLayout";

const searchWidth = "mx-auto w-full max-w-(--pds-page-detail)";

// Keep controls mounted while narrowing the list. Some device preferences
// render nothing when unsupported, so only nonempty rows count as matches.
export function SettingsIndex({ groups }: {
  groups: { label?: string; rows: Record<string, ReactNode> }[];
}) {
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const search = query.trim().toLocaleLowerCase();
  const words = search.split(/\s+/);
  return <SettingsPanel aria-label="General settings" className="w-full">
    <SearchField className={searchWidth} inputRef={input} label="Search settings"
      clearLabel="Clear settings search" value={query} onChange={setQuery} />
    <div className={cn("group/results -mb-(--pds-space-section)", search ? searchWidth : "columns-[21rem] gap-6")}>
      {search && <p role="status" className="px-3 pb-(--pds-space-section) text-sm text-muted-foreground group-has-[[data-match]:not(:empty)]/results:hidden">
        No matching settings
      </p>}
      {groups.map(({ label, rows }) =>
        <SettingsGroup key={label ?? "actions"} label={label}
          className="break-inside-avoid pb-(--pds-space-section) [&:not(:has([data-match]:not(:empty)))]:hidden">
          <SettingsCard>
            {Object.entries(rows).map(([terms, control]) => {
              const text = [label, terms].join(" ").toLocaleLowerCase();
              const match = words.every(word => text.includes(word));
              return <SettingsRow key={terms} hidden={!match} data-match={match || undefined}>{control}</SettingsRow>;
            })}
          </SettingsCard>
        </SettingsGroup>)}
    </div>
  </SettingsPanel>;
}
