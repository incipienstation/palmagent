import type { ComponentProps } from "react";
import { Search } from "lucide-react";
import type { SearchFieldProps } from "@/components/ui/search-field";
import { Button } from "@/components/ui/button";
import { Stack, Text } from "../primitives/layout";
import { Status } from "./Feedback";
import { clearFilters, FilterChips, type ActiveFilter, type FilterSet } from "./FilterPanel";
import { ViewState } from "./ViewState";

export type SearchFilter<T> = ActiveFilter & { matches(item: T): boolean };

export type SearchResult<T = unknown> = {
  query: string; needle: string; rows: T[]; active?: FilterSet; hidden: number;
  recovery?: "query" | "filters";
};

// Pass the complete collection for this scope, before paging or grouping.
// A match outside that scope can never be recovered by clearing a filter.
export function searchCollection<T>(items: T[], query: string, matches: (item: T, needle: string) => boolean,
  panel?: FilterSet<SearchFilter<T>>): SearchResult<T> {
  const active = panel?.filters.length ? panel : undefined;
  const needle = query.trim().toLocaleLowerCase();
  const candidates = needle ? items.filter(item => matches(item, needle)) : items;
  const rows = active ? candidates.filter(item => active.filters.every(filter => filter.matches(item))) : candidates;
  const hidden = candidates.length - rows.length;
  // Only offer to clear filters if they can reveal a match for this query.
  let recovery: SearchResult["recovery"];
  if (!rows.length) {
    if (hidden) recovery = "filters";
    else if (needle) recovery = "query";
  }
  return { query, needle, rows, active, hidden, recovery };
}

type Props = Omit<ComponentProps<typeof ViewState>, "hasRows" | "filtered" | "noResults"> & {
  result: SearchResult;
  noMatches: string;
  filterMiss?: string;
  summary?(count: number): string;
  suppressEmpty?: boolean;
} & (
  | { compact: true; expand?: { label: string; onSelect(query: string): void } }
  | { compact?: false; search: Pick<SearchFieldProps, "inputRef" | "onChange"> }
);

function NoResults(props: Props) {
  const { result: { needle, hidden, active, recovery }, noMatches, filterMiss } = props;
  const reset = recovery === "filters" && active;
  const title = !reset ? noMatches : !needle ? filterMiss ?? "No matches with these filters"
    : `${hidden} ${hidden === 1 ? "match" : "matches"} hidden by filters`;
  if (props.compact) return <Status className="px-5 py-2">{title}</Status>;
  return <Stack gap="group" align="center" className="px-4 py-10 text-center">
    <Text role="status" variant="heading" tone="strong" className="wrap-anywhere">{title}</Text>
    {reset ? <Button variant="outline" shape="pill" onClick={() => clearFilters(reset.filters, reset.trigger)}>Clear filters</Button>
      : <Button variant="outline" shape="pill" onClick={() => {
        props.search.onChange("");
        props.search.inputRef.current?.focus();
      }}>Clear search</Button>}
  </Stack>;
}

// Render beside the rows so refresh, filtering and recovery keep the scrollport mounted.
export function SearchResults(props: Props) {
  const { result: { rows, needle, active, recovery, query }, summary, suppressEmpty, ...view } = props;
  const showSummary = summary && (needle || active) && (rows.length > 0 || (recovery === "filters" && !needle));
  const expand = props.compact && props.expand;
  return <>
    {view.loaded && (active || showSummary) && <div className="flex flex-col gap-2 px-4 pt-2">
      {active && <FilterChips {...active} showReset={props.compact || !!view.error || !recovery} />}
      {showSummary && <p role="status" className="text-xs text-muted-foreground">{summary(rows.length)}</p>}
    </div>}
    <ViewState {...view} hasRows={!!rows.length} filtered={!!recovery} empty={!suppressEmpty && view.empty}
      noResults={!suppressEmpty && <NoResults {...props} />} />
    {expand && needle && <Button type="button" variant="ghost" size="sm" className="mx-2 justify-start"
      data-navigation-entry={view.loaded && !view.error && !rows.length ? "" : undefined}
      onClick={() => expand.onSelect(query)}><Search data-icon="inline-start" />{expand.label}</Button>}
  </>;
}
