import type { Repo } from "@palmagent/shared";
import { Folder } from "lucide-react";
import { Item } from "@/design-system/primitives/Item";
import { Icon, Inline, Surface, Text } from "@/design-system/primitives/layout";
import { compactActivityTime } from "@/format";
import { spaceActivitySummary, type SpaceActivity } from "@/space-context";
import { Button } from "@/components/ui/button";

export function SpaceRow({ repo, activity, loading, qualifier, onSelect, current }: {
  repo: Repo; activity?: SpaceActivity; loading?: boolean; qualifier?: string; onSelect(): void; current?: boolean;
}) {
  const summary = loading ? "" : spaceActivitySummary(activity);
  const latest = activity?.latest;
  return <Button size="item" variant={current ? "selected" : "ghost"} onClick={onSelect}
    aria-current={current} className="px-2">
    <Item inset={false}
      start={<Surface asChild radius="row" padding="compact"><span><Icon icon={Folder} tone="muted" /></span></Surface>}
      label={<Text variant="reading" weight={current ? "semibold" : "medium"}>{repo.name}</Text>} labelLines={2}
      description={qualifier && <span title={repo.path}>{qualifier}</span>} descriptionLines={1}
      status={loading ? <span role="status" aria-label="Loading recent activity" className="block h-3 w-8 animate-pulse rounded-full bg-muted motion-reduce:animate-none" /> :
        <Inline asChild wrap justify="between" gap="related">
          <span>
            {summary && <Text variant="note" tone={activity?.attention ? "warning" : "muted"}>{summary}</Text>}
            {!!latest && <Text asChild variant="note" tone="muted" tabular className="whitespace-nowrap">
              <time dateTime={new Date(latest).toISOString()} title={new Date(latest).toLocaleString()}>
                <span className="sr-only">Last active </span>{compactActivityTime(latest, { ago: true })}
              </time>
            </Text>}
          </span>
        </Inline>} />
  </Button>;
}
