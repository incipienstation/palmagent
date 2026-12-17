import { DetailList } from "@/design-system/patterns/DetailList";
import { ListState, LoadError, Status } from "@/design-system/patterns/ViewState";
import { FloatingSearch } from "@/design-system/patterns/FloatingSearch";
import { Page } from "@/design-system/patterns/Page";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import type { Repo, TaskState } from "@palmagent/shared";
import { Folder, Folders, Plus, Search } from "lucide-react";
import type { ConnState } from "../hooks/useInbox";
import { useRepos } from "../hooks/useRepos";
import { useActionState } from "../action-state";
import { useUpdateState } from "../update-state";
import { Divider } from "@/design-system/primitives/Divider";
import { Stack } from "@/design-system/primitives/layout";
import { SpaceRow } from "@/design-system/product/SpaceRow";
import { goBackTo, navigate } from "../router";
import { selectedSpaceKey, spaceActivities, spaceActivitySummary, spacePath, spaceQualifier, type SpaceActivity } from "../space-context";

import { AppBar } from "./AppShell";
import { useAppNavigation } from "./AppNavigation";
import { NavigationPortal } from "./DesktopNavigation";
import { NavigationEntry } from "./NavigationSection";
import { SearchField } from "./SearchField";
import { useListPosition } from "../hooks/useListPosition";
import { InboxView } from "./Inbox";
import { EmptyState } from "./EmptyState";
import { PullToRefresh } from "./PullToRefresh";
import { RepoPicker } from "./RepoPicker";
import { Button } from "./ui/button";

export function SpacesView({ tasks, conn, loading, onRefresh, repoId, all }: {
  tasks: TaskState[]; conn: ConnState; loading: boolean; onRefresh: () => Promise<void>; repoId?: string; all?: boolean;
}) {
  const desktop = useAppNavigation()?.desktop;
  const [lastSpace, selectSpace] = useActionState(selectedSpaceKey, "");
  const { repos, loading: reposLoading, error, refresh, refreshing } = useRepos();
  const [query, setQuery] = useActionState("spaces:query", "");
  const [adding, setAdding] = useUpdateState("spaces:adding", false);
  const searchRef = useRef<HTMLInputElement>(null);
  // Freeze the initial activity order while browsing; live counters can update
  // without moving the row under a pointer. Newly connected Spaces append.
  const order = useRef<string[]>([]);
  const activities = useMemo(() => spaceActivities(tasks), [tasks]);
  const rows = useMemo(() => {
    const sorted = [...repos.values()].sort((a, b) => (activities.get(b.id)?.latest ?? 0) - (activities.get(a.id)?.latest ?? 0) || a.name.localeCompare(b.name));
    if (loading) return sorted;
    for (const repo of sorted) if (!order.current.includes(repo.id)) order.current.push(repo.id);
    const positions = new Map(order.current.map((id, index) => [id, index]));
    return sorted.sort((a, b) => (positions.get(a.id) ?? Infinity) - (positions.get(b.id) ?? Infinity));
  }, [repos, activities, loading]);
  const needle = query.trim().toLocaleLowerCase();
  const matches = rows.filter(repo => `${repo.name} ${repo.path}`.toLocaleLowerCase().includes(needle));
  // Keep the landing selection stable when Back returns from an explicit Space.
  const current = repoId ?? (desktop && !all && !loading ? rows[0]?.id : undefined);
  useEffect(() => {
    if (current && repos.has(current) && lastSpace !== current) selectSpace(current);
  }, [current, lastSpace, repos, selectSpace]);
  const pending = reposLoading || !!desktop && !all && loading;
  const clear = () => { setQuery(""); searchRef.current?.focus(); };
  const add = () => setAdding(true);
  const failure = error && <LoadError busy={refreshing} onRetry={() => void refresh().catch(() => {})}>{error}</LoadError>;
  const picker = <RepoPicker open={adding} repos={[...repos.values()]} onClose={() => setAdding(false)}
    onRegistered={repo => { setAdding(false); setQuery(""); navigate(spacePath(repo.id)); }} onChanged={() => void refresh().catch(() => {})} />;
  if (current) return <>
    <NavigationPortal>
      <SpaceNavigation search={searchRef} current={current} matches={matches} repos={repos} query={query} setQuery={setQuery}
        activities={activities} pending={pending} error={error} add={add} />
    </NavigationPortal>
    <InboxView key={current} repoId={current} tasks={tasks} conn={conn} loading={loading} onRefresh={onRefresh} />
    {picker}
  </>;
  return <Page>
    <AppBar title={desktop && all ? "All Spaces" : "Spaces"} back={!!desktop && all} onBack={() => goBackTo("/spaces")} conn={conn}>
      <Button variant="secondary" shape="pill" onClick={add}><Plus data-icon="inline-start" />Add Space</Button>
    </AppBar>
    <FloatingSearch desktop={!!desktop} inputRef={searchRef} label="Search Spaces" clearLabel="Clear Space search" placeholder="Search Spaces…" value={query} onChange={setQuery}>
      <PullToRefresh className="dock-scroll min-h-0 flex-1" scrollKey={!pending ? `spaces:${query}` : undefined} onRefresh={async () => { await Promise.all([onRefresh(), refresh()]); }}>
        <div className="flex flex-col gap-4 px-4 pt-2 pb-4">
          <ListState loading={pending} label="Loading Spaces" hasRows={!!matches.length} error={failure}
            empty={<EmptyState icon={needle ? Search : Folder} title={needle ? "No Spaces found" : "Connect your first Space"}
              subtitle={needle ? "Try another name or folder." : "Connect a folder to start working with Palmagent."}
              action={needle ? { label: "Clear search", onClick: clear } : { label: "Add Space", onClick: add }} />} />
          {matches.length > 0 && <section aria-label="Spaces list">
            {needle && <p role="status" className="px-2 pb-1 text-xs text-muted-foreground">
              {matches.length} {matches.length === 1 ? "match" : "matches"}
            </p>}
            <ul data-pds-density="comfortable" className="divide-y divide-border/60">
              {matches.map(repo => <li key={repo.id}><SpaceRow repo={repo} activity={activities.get(repo.id)} loading={loading}
                onSelect={() => navigate(spacePath(repo.id))} qualifier={spaceDetail(repo, repos, needle)} /></li>)}
            </ul>
          </section>}
        </div>
      </PullToRefresh>
    </FloatingSearch>
    {picker}
  </Page>;
}

function spaceDetail(repo: Repo, repos: Map<string, Repo>, needle: string) {
  return spaceQualifier(repo, repos) ?? (needle && !repo.name.toLocaleLowerCase().includes(needle) ? repo.path : undefined);
}

function SpaceNavigation({ search, current, matches, repos, query, setQuery, activities, pending, error, add }: {
  search: RefObject<HTMLInputElement | null>; current: string; matches: Repo[]; repos: Map<string, Repo>; query: string; setQuery(value: string): void;
  activities: Map<string, SpaceActivity>; pending: boolean; error: string; add(): void;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const needle = query.trim().toLocaleLowerCase();
  useListPosition(viewport, pending ? undefined : "space-list:" + query);
  return <DetailList viewport={viewport} onCancel={() => { setQuery(""); search.current?.focus(); }}
    header={<SearchField inputRef={search} label="Search Spaces" placeholder="Search Spaces" clearLabel="Clear Space search"
      value={query} onChange={setQuery} compact className="mx-3 mb-1 shrink-0" />}
    footer={<>
      <Divider inset="row" />
      <Stack gap="none" className="shrink-0 p-2">
        <Button variant="ghost" size="sm" className="justify-start" onClick={() => navigate("/all-spaces")}><Folders />All Spaces</Button>
        <Button variant="ghost" size="sm" className="justify-start" onClick={add}><Plus />Add Space</Button>
      </Stack>
    </>}>
    <section aria-label="Spaces list">
      {matches.map(repo => {
        const activity = activities.get(repo.id);
        const suffix = spaceDetail(repo, repos, needle);
        return <NavigationEntry key={repo.id} current={current === repo.id} title={repo.path} description={suffix}
          start={<Folder />} end={!!activity?.attention && <span className="size-2 rounded-full bg-warning" aria-label="Tasks need attention" />}
          aria-description={spaceActivitySummary(activity)} onClick={() => { if (current !== repo.id) navigate(spacePath(repo.id)); }}>
          {repo.name}
        </NavigationEntry>;
      })}
      <ListState compact label="Loading Spaces" loading={pending} hasRows={!!matches.length}
        error={error && !matches.length && <Status className="px-3 py-2">Couldn’t load Spaces.</Status>}
        empty={<Status className="px-3 py-2">{needle ? "No Spaces found" : "No Spaces yet"}</Status>} />
    </section>
  </DetailList>;
}
