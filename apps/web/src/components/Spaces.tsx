import { useEffect, useMemo, useRef, type RefObject } from "react";
import type { Repo, TaskState } from "@palmagent/shared";
import { Folder, Folders, Plus, Search } from "lucide-react";
import type { ConnState } from "../hooks/useInbox";
import { useRepos } from "../hooks/useRepos";
import { useActionState } from "../action-state";
import { useUpdateState } from "../update-state";
import { compactActivityTime } from "../format";
import { cn } from "../lib/utils";
import { goBackTo, navigate } from "../router";
import { selectedSpaceKey, spaceActivities, spaceActivitySummary, spacePath, spaceQualifier, type SpaceActivity } from "../space-context";

import { AppBar, AppShell } from "./AppShell";
import { useAppNavigation } from "./AppNavigation";
import { NavigationPanel } from "./DesktopNavigation";
import { NavigationEntry, NavigationLabel } from "./NavigationSection";
import { SearchField } from "./SearchField";
import { ScrollArea } from "./ui/scroll-area";
import { useListPosition } from "../hooks/useListPosition";
import { InboxView } from "./Inbox";
import { EmptyState } from "./EmptyState";
import { PullToRefresh } from "./PullToRefresh";
import { RepoPicker } from "./RepoPicker";
import { Alert } from "./ui/alert";
import { Button } from "./ui/button";
import { ListSearch } from "./ListSearch";
import { Skeleton } from "./ui/skeleton";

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
  const picker = <RepoPicker open={adding} repos={[...repos.values()]} onClose={() => setAdding(false)}
    onRegistered={repo => { setAdding(false); setQuery(""); navigate(spacePath(repo.id)); }} onChanged={() => void refresh().catch(() => {})} />;
  if (current) return <>
    <NavigationPanel onCancel={() => { setQuery(""); searchRef.current?.focus(); }}>
      <SpaceNavigation search={searchRef} current={current} matches={matches} repos={repos} query={query} setQuery={setQuery}
        activities={activities} pending={pending} error={error} add={add} />
    </NavigationPanel>
    <InboxView key={current} repoId={current} tasks={tasks} conn={conn} loading={loading} onRefresh={onRefresh} />
    {picker}
  </>;
  return <AppShell>
    <AppBar title={desktop && all ? "All Spaces" : "Spaces"} back={!!desktop && all} onBack={() => goBackTo("/spaces")} conn={conn}>
      <Button variant="secondary" className="rounded-full" onClick={add}><Plus data-icon="inline-start" />Add Space</Button>
    </AppBar>
    <div className="flex min-h-0 flex-1 flex-col">
      <ListSearch inputRef={searchRef} label="Search Spaces" clearLabel="Clear Space search" placeholder="Search Spaces…" value={query} onChange={setQuery} />
      <PullToRefresh className="min-h-0 flex-1" scrollKey={!pending ? `spaces:${query}` : undefined} onRefresh={async () => { await Promise.all([onRefresh(), refresh()]); }}>
      <div className="flex flex-col gap-4 px-4 pt-2 pb-4">
        {error && <Alert variant="destructive"><p>{error}</p><Button variant="outline" disabled={refreshing} onClick={() => void refresh().catch(() => {})}>Retry</Button></Alert>}
        {pending ? <div aria-label="Loading Spaces" aria-busy="true" className="flex flex-col">
          {[0, 1, 2].map(i => <div key={i} className="flex min-h-14 items-center gap-3 px-2"><Skeleton className="size-8 rounded-lg" /><Skeleton className="h-4 w-1/3" /><Skeleton className="ml-auto h-3 w-8" /></div>)}
        </div> : <>
          {matches.length > 0 && <section aria-label="Spaces list">
            {needle && <p role="status" className="px-2 pb-1 text-xs text-muted-foreground">
              {matches.length} {matches.length === 1 ? "match" : "matches"}
            </p>}
            <ul className="divide-y divide-border/60">
              {matches.map(repo => <li key={repo.id}><SpaceRow repo={repo} activity={activities.get(repo.id)} loading={loading}
                qualifier={spaceDetail(repo, repos, needle)} /></li>)}
            </ul>
          </section>}
          {!matches.length && !error && <EmptyState icon={needle ? Search : Folder} title={needle ? "No Spaces found" : "Connect your first Space"}
            subtitle={needle ? "Try another name or folder." : "Connect a folder to start working with Palmagent."}
            action={needle ? { label: "Clear search", onClick: clear } : { label: "Add Space", onClick: () => setAdding(true) }} />}
        </>}
      </div>
      </PullToRefresh>
    </div>
    {picker}
  </AppShell>;
}

function spaceDetail(repo: Repo, repos: Map<string, Repo>, needle: string) {
  return spaceQualifier(repo, repos) ?? (needle && !repo.name.toLocaleLowerCase().includes(needle) ? repo.path : undefined);
}

function SpaceRow({ repo, activity, loading, qualifier }: { repo: Repo; activity?: SpaceActivity; loading: boolean; qualifier?: string }) {
  const summary = loading ? "" : spaceActivitySummary(activity);
  const latest = activity?.latest;
  return <Button variant="ghost" className="h-auto min-h-14 w-full justify-start gap-3 rounded-lg px-2 py-2 text-left" onClick={() => navigate(spacePath(repo.id))}>
    <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground"><Folder /></span>
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="line-clamp-2 whitespace-normal break-words text-[15px] leading-5 md:text-base">{repo.name}</span>
      {qualifier && <span className="truncate text-xs font-normal text-muted-foreground" title={repo.path}>{qualifier}</span>}
      {summary && <span className={cn("whitespace-normal text-xs font-normal text-muted-foreground", activity?.attention && "text-status-approval-fg")}>{summary}</span>}
    </span>
    {loading ? <Skeleton className="h-3 w-8" aria-label="Loading recent activity" /> : latest ? <time className="shrink-0 text-xs font-normal tabular-nums text-muted-foreground"
      dateTime={new Date(latest).toISOString()} title={new Date(latest).toLocaleString()}><span className="sr-only">Last active </span>{compactActivityTime(latest, { ago: true })}</time> : null}
  </Button>;
}

function SpaceNavigation({ search, current, matches, repos, query, setQuery, activities, pending, error, add }: {
  search: RefObject<HTMLInputElement | null>; current: string; matches: Repo[]; repos: Map<string, Repo>; query: string; setQuery(value: string): void;
  activities: Map<string, SpaceActivity>; pending: boolean; error: string; add(): void;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const needle = query.trim().toLocaleLowerCase();
  useListPosition(viewport, pending ? undefined : "space-list:" + query);
  return <>
    <SearchField inputRef={search} label="Search Spaces" placeholder="Search Spaces" clearLabel="Clear Space search"
      value={query} onChange={setQuery} compact className="mx-3 mb-1 shrink-0" />
    <ScrollArea className="flex-1" contentClassName="p-2 pt-1" viewportProps={{ ref: viewport }}>
      <section aria-label="Spaces list">
        {matches.map(repo => {
          const activity = activities.get(repo.id);
          const suffix = spaceDetail(repo, repos, needle);
          return <NavigationEntry key={repo.id} current={current === repo.id} title={repo.path} className={suffix ? "min-h-12" : undefined}
            aria-description={spaceActivitySummary(activity)} onClick={() => { if (current !== repo.id) navigate(spacePath(repo.id)); }}>
            <Folder className="text-muted-foreground" />
            <NavigationLabel detail={suffix}>{repo.name}</NavigationLabel>
            {!!activity?.attention && <span className="ml-auto size-2 shrink-0 rounded-full bg-amber" aria-label="Tasks need attention" />}
          </NavigationEntry>;
        })}
        {!matches.length && <p role="status" className="px-3 py-2 text-sm text-muted-foreground">
          {pending ? "Loading Spaces…" : error ? "Couldn’t load Spaces." : query.trim() ? "No Spaces found" : "No Spaces yet"}
        </p>}
      </section>
    </ScrollArea>
    <div className="flex shrink-0 flex-col border-t p-2">
      <Button variant="ghost" size="sm" className="justify-start" onClick={() => navigate("/all-spaces")}><Folders />All Spaces</Button>
      <Button variant="ghost" size="sm" className="justify-start" onClick={add}><Plus />Add Space</Button>
    </div>
  </>;
}
