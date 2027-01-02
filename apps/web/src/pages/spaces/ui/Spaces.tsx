import { useListDetailNavigation } from "@/shared/ui/patterns/ListDetail";
import { NavigationPanel } from "@/shared/ui/patterns/NavigationPanel";
import { LoadError, Status } from "@/shared/ui/patterns/Feedback";
import { searchCollection, SearchResults, type SearchResult } from "@/shared/ui/patterns/SearchResults";
import { CollectionScreen } from "@/design-system/screens/CollectionScreen";
import { useRef, type RefObject } from "react";
import type { Repo } from "@palmagent/shared";
import { Folder, Folders, Plus } from "lucide-react";
import { refreshCollection, type Inbox } from "@/hooks/useInbox";
import { useUpdateState } from "@/update-state";
import { Divider } from "@/shared/ui/primitives/Divider";
import { Stack } from "@/shared/ui/primitives/layout";
import { SpaceRow } from "@/design-system/product/SpaceRow";
import { goBackTo, navigate } from "@/router";
import { spaceMatcher, spaceActivitySummary, spaceDetail, spacePath, spaceQualifier } from "@/space-context";

import { AppBar } from "@/components/AppShell";
import { useAppNavigation } from "@/navigation-context";
import { NavigationEntry } from "@/shared/ui/patterns/Navigation";
import { SearchField } from "@/shared/ui/search-field";
import { TaskCollection } from "@/components/TaskCollection";
import { EmptyState } from "@/components/EmptyState";
import { RepoPicker } from "@/components/RepoPicker";
import { Button } from "@/shared/ui/button";
import { useSpaceList } from "../model/useSpaceList";
import { SpaceDetails } from "./SpaceTools";

export function SpacesView({ inbox, repoId, all }: { inbox: Inbox; repoId?: string; all?: boolean }) {
  const { loading, conn } = inbox;
  const desktop = useAppNavigation()?.desktop;
  const docked = !!desktop && !all;
  const list = useSpaceList(inbox, repoId, docked);
  const { current, rows, activities, repos, query, setQuery, pending, loaded, error, retry, refresh } = list;
  const [adding, setAdding] = useUpdateState("spaces:adding", false);
  const searchRef = useRef<HTMLInputElement>(null);
  const result = searchCollection(rows, query, spaceMatcher(repos));
  const { needle, rows: matches } = result;
  const { entryRef, detailRef, overviewRef } = useListDetailNavigation(repoId, { docked });
  const field = { inputRef: searchRef, value: query, onChange: setQuery };
  const add = () => setAdding(true);
  const picker = <RepoPicker open={adding} repos={[...repos.values()]} onClose={() => setAdding(false)}
    onRegistered={repo => { setAdding(false); setQuery(""); navigate(spacePath(repo.id)); }} onChanged={retry.onRetry} />;
  if (current) {
    const space = repos.get(current);
    return <>
      <SpaceNavigation search={searchRef} list={list} result={result} add={add} />
      <TaskCollection key={current} inbox={inbox} repoId={current} header={(filters, notice) => (
        <AppBar back backRef={detailRef} title={space?.name ?? "Space"} subtitle={space && spaceQualifier(space, repos)}
          onBack={() => goBackTo(desktop ? "/all-spaces" : "/spaces")} conn={conn} notice={notice}>
          {filters}
          {space && <SpaceDetails repo={space} />}
        </AppBar>
      )} />
      {picker}
    </>;
  }
  return <>
    <CollectionScreen header={<AppBar titleRef={overviewRef} title={desktop && all ? "All Spaces" : "Spaces"} back={!!desktop && all} onBack={() => goBackTo("/spaces")} conn={conn}>
      <Button variant="ghost" shape="pill" onClick={add}><Plus data-icon="inline-start" />Add Space</Button>
    </AppBar>}
      desktop={!!desktop} {...field} label="Search Spaces" clearLabel="Clear Space search" placeholder="Search Spaces…"
      scrollKey={!pending ? `spaces:${query}` : undefined} onRefresh={() => refreshCollection(inbox, refresh)}>
        <div className="flex flex-col gap-4 px-2 pt-2 pb-4 md:px-4">
          {inbox.error && <LoadError busy={inbox.refreshing} onRetry={() => void inbox.refresh()}>{inbox.error}</LoadError>}
          <SearchResults result={result} search={field} noMatches="No Spaces found" pending={pending || retry.busy}
            summary={count => `${count} ${count === 1 ? "match" : "matches"}`} loaded={loaded} label="Loading Spaces"
            error={error} errorTitle={!loaded ? "Couldn’t load Spaces" : undefined} retry={retry}
            empty={<EmptyState icon={Folder} title="Connect your first Space" subtitle="Connect a folder to start working with Palmagent."
              action={{ label: "Add Space", onClick: add }} />} />
          {matches.length > 0 && <section aria-label="Spaces list">
            <ul>
              {matches.map(repo => <li key={repo.id}><SpaceRow ref={entryRef(repo.id)} repo={repo} activity={activities.get(repo.id)} loading={loading}
                onSelect={() => navigate(spacePath(repo.id))} qualifier={spaceDetail(repo, repos, needle)} /></li>)}
            </ul>
          </section>}
        </div>
    </CollectionScreen>
    {picker}
  </>;
}

function SpaceNavigation({ search, list, result, add }: {
  search: RefObject<HTMLInputElement | null>; list: ReturnType<typeof useSpaceList>; result: SearchResult<Repo>; add(): void;
}) {
  const { current, repos, setQuery, activities, pending, error, retry, loaded } = list;
  const { rows: matches, query, needle } = result;
  return <NavigationPanel scrollKey={pending ? undefined : "space-list:" + needle} activeId={pending || needle ? undefined : current}
    onCancel={() => { setQuery(""); search.current?.focus(); }}
    header={<SearchField inputRef={search} label="Search Spaces" clearLabel="Clear Space search"
      value={query} onChange={setQuery} compact className="mx-3 mb-1 shrink-0" />}
    footer={<>
      <Divider inset="row" />
      <Stack gap="none" className="shrink-0 p-2">
        <Button variant="ghost" size="sm" className="justify-start" onClick={() => navigate("/all-spaces")}><Folders />All Spaces</Button>
        <Button variant="ghost" size="sm" className="justify-start" onClick={add}><Plus />Add Space</Button>
      </Stack>
    </>}>
    <section aria-label="Spaces list">
      <SearchResults compact result={result} noMatches="No Spaces found" label="Loading Spaces"
        pending={pending || retry.busy} loaded={loaded} error={error} retry={retry} refreshLabel="Refreshing Spaces"
        empty={<Status className="px-3 py-2">No Spaces yet</Status>} />
      {matches.map(repo => {
        const activity = activities.get(repo.id);
        const suffix = spaceDetail(repo, repos, needle);
        return <NavigationEntry key={repo.id} current={current === repo.id} title={repo.path} description={suffix}
          start={<Folder />} end={!!activity?.attention && <span className="size-2 rounded-full bg-warning" aria-label="Tasks need attention" />}
          aria-description={spaceActivitySummary(activity)} onClick={() => { if (current !== repo.id) navigate(spacePath(repo.id)); }}>
          {repo.name}
        </NavigationEntry>;
      })}
    </section>
  </NavigationPanel>;
}
