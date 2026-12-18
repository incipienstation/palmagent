import type { ReactNode } from "react";
import { Folder, GitBranch } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectGroup, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Pending } from "@/components/ui/spinner";

type SpaceChoice = {
  value: string; onChange(value: string): void; options: ReactNode;
  disabled?: boolean; loading?: boolean; isolated?: boolean;
};

export function TaskDestination({ space, children }: { space: SpaceChoice | false; children: ReactNode }) {
  return <div className="@container/destination flex max-w-full min-w-0 items-center justify-center gap-2">
    {space && <Select value={space.value} disabled={space.disabled} onValueChange={space.onChange}>
      <SelectTrigger variant="toolbar" aria-label="Space" aria-description={space.isolated ? "Isolated worktree" : undefined}
        className="w-auto min-w-0 max-w-1/2 shrink justify-start rounded-full bg-muted px-3 font-medium hover:bg-secondary @max-[18rem]/destination:px-2">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2">
          <span className="flex max-w-full min-w-0 items-center gap-1.5">
            <Folder className="size-4 @max-[18rem]/destination:hidden" /><span className="truncate"><SelectValue placeholder={space.loading ? <Pending>Loading Spaces</Pending> : "Choose a Space"} /></span>
          </span>
          {space.isolated && <Badge variant="secondary"><GitBranch />Isolated</Badge>}
        </span>
      </SelectTrigger>
      <SelectContent><SelectGroup>{space.options}</SelectGroup></SelectContent>
    </Select>}
    {children}
  </div>;
}
