import type { Ref } from "react";
import type { Repo } from "@palmagent/shared";
import { Folder } from "lucide-react";
import { Item } from "@/design-system/primitives/Item";
import { Icon, Text } from "@/design-system/primitives/layout";
import { compactActivityTime } from "@/format";
import { spaceActivitySummary, type SpaceActivity } from "@/space-context";
import { Button } from "@/components/ui/button";

export function SpaceRow({ ref, repo, activity, loading, qualifier, onSelect, current }: {
  ref?: Ref<HTMLButtonElement>; repo: Repo; activity?: SpaceActivity; loading?: boolean; qualifier?: string; onSelect(): void; current?: boolean;
}) {
  const summary = loading ? "" : spaceActivitySummary(activity);
  const latest = activity?.latest;
  return <Button ref={ref} size="item" variant={current ? "selected" : "ghost"} onClick={onSelect}
    aria-current={current} className="px-2">
    <Item inset={false}
      start={<Icon icon={Folder} tone={current ? "default" : "muted"} />}
      label={<Text variant="list" weight={current ? "semibold" : "medium"}>{repo.name}</Text>} labelLines={2}
      description={qualifier && <span title={repo.path}>{qualifier}</span>} descriptionLines={1}
      status={loading ? <span role="status" aria-label="Loading recent activity" className="block h-3 w-8 animate-pulse rounded-full bg-muted motion-reduce:animate-none" /> :
        summary && <Text variant="note" tone={activity?.attention ? "warning" : "muted"}>{summary}</Text>}
      end={!loading && !!latest && <Text asChild variant="note" tone="muted" tabular className="whitespace-nowrap">
        <time dateTime={new Date(latest).toISOString()} title={new Date(latest).toLocaleString()}>
          <span className="sr-only">Last active </span>{compactActivityTime(latest, { ago: true })}
        </time>
      </Text>} />
  </Button>;
}
