import type { ReactNode } from "react";
import { Folder, GitBranch } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Pending } from "@/components/ui/spinner";
import { OptionItem, OptionList } from "../patterns/OptionList";
import { ComposerMenu, useComposerMenu } from "./ComposerMenu";

type SpaceChoice = {
  value: string; onChange(value: string): void; options: { value: string; label: ReactNode; text?: string }[];
  disabled?: boolean; loading?: boolean; isolated?: boolean;
};

export function TaskDestination({ space, children }: { space: SpaceChoice | false; children: ReactNode }) {
  const menu = useComposerMenu();
  return <div className="@container/destination flex w-full max-w-full min-w-0 items-center justify-center gap-2">
    {space && <Select value={space.value} disabled={space.disabled} onValueChange={space.onChange}>
      <SelectTrigger {...menu.trigger} variant="toolbar" aria-label="Space" aria-description={space.isolated ? "Isolated worktree" : undefined}
        className="w-auto min-w-0 max-w-1/2 shrink justify-start rounded-full bg-muted px-3 font-medium hover:bg-secondary @max-[18rem]/destination:px-2">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2">
          <span className="flex max-w-full min-w-0 items-center gap-1.5">
            <Folder className="size-4 @max-[18rem]/destination:hidden" /><span className="truncate"><SelectValue placeholder={space.loading ? <Pending>Loading Spaces</Pending> : "Choose a Space"} /></span>
          </span>
          {space.isolated && <Badge variant="secondary"><GitBranch />Isolated</Badge>}
        </span>
      </SelectTrigger>
      <SelectContent><SelectGroup>{space.options.map(option =>
        <SelectItem key={option.value} value={option.value} textValue={option.text}>{option.label}</SelectItem>)}</SelectGroup></SelectContent>
    </Select>}
    {space && <ComposerMenu menu={menu} label="Space">
      <OptionList label="Space" selection={{ value: space.value, onChange: (value: string) => {
        menu.setOpen(false);
        space.onChange(value);
      } }}>
        {space.options.map(option => <OptionItem key={option.value} value={option.value} label={option.label} />)}
      </OptionList>
    </ComposerMenu>}
    {children}
  </div>;
}
