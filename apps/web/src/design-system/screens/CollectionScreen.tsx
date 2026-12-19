import type { ComponentProps, ReactNode } from "react";
import { PullToRefresh } from "@/components/PullToRefresh";
import { cn } from "@/lib/utils";
import { FloatingSearch } from "../patterns/FloatingSearch";
import { Page } from "../patterns/Page";

type Props = Omit<ComponentProps<typeof FloatingSearch>, "children"> &
  Pick<ComponentProps<typeof PullToRefresh>, "scrollKey" | "onRefresh"> & {
    header: ReactNode; children: ReactNode; grouped?: boolean;
  };

export function CollectionScreen({ header, grouped, scrollKey, onRefresh, children, ...search }: Props) {
  return <Page width={grouped ? "list" : "standard"}>
    {header}
    <FloatingSearch {...search}>
      <PullToRefresh scrollKey={scrollKey} onRefresh={onRefresh}
        className={cn("dock-scroll min-h-0 min-w-0 flex-1", grouped && "list-grouped [--sticky-height:3.5rem]")}>
        {children}
      </PullToRefresh>
    </FloatingSearch>
  </Page>;
}

export function CollectionGroupHeader({ children }: { children: ReactNode }) {
  return <div className="sticky top-(--list-inset) z-(--pds-layer-sticky) flex items-center bg-background">
    {children}
  </div>;
}
