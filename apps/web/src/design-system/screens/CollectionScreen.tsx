import type { ComponentProps, ReactNode } from "react";
import { PullToRefresh } from "@/components/PullToRefresh";
import { cn } from "@/lib/utils";
import { FloatingSearch } from "../patterns/FloatingSearch";
import { Page } from "../patterns/Page";

type Props = Omit<ComponentProps<typeof FloatingSearch>, "children"> &
  Pick<ComponentProps<typeof PullToRefresh>, "scrollKey" | "onRefresh"> & {
    header: ReactNode; children: ReactNode; grouping?: ReactNode; grouped?: boolean;
  };

export function CollectionScreen({ header, grouping, grouped, scrollKey, onRefresh, children, ...search }: Props) {
  return <Page width={grouped ? "list" : "standard"}>
    {header}
    <FloatingSearch {...search}>
      <PullToRefresh scrollKey={scrollKey} onRefresh={onRefresh}
        className={cn("dock-scroll min-h-0 min-w-0 flex-1", grouped && "[--sticky-height:3.5rem]",
          grouping && "[--grouping-height:4rem]")}>
        {children}
      </PullToRefresh>
      {grouping}
    </FloatingSearch>
  </Page>;
}
