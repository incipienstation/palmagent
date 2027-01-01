import type { TaskSection } from "@/lib/task-order";
import type { ComponentProps, ReactNode, Ref } from "react";
import { ChevronRight } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { Disclosure, DisclosureContent, type DisclosureState, DisclosureTrigger } from "@/shared/ui/disclosure";
import { PullToRefresh } from "@/components/PullToRefresh";
import { cn } from "@/shared/lib/utils";
import { FloatingSearch } from "@/shared/ui/patterns/FloatingSearch";
import { Page } from "@/shared/ui/patterns/Page";

type Props = Omit<ComponentProps<typeof FloatingSearch>, "children"> &
  Pick<ComponentProps<typeof PullToRefresh>, "scrollKey" | "onRefresh"> & {
    header: ReactNode; children: ReactNode; grouped?: boolean;
  };

export function CollectionScreen({ header, grouped, scrollKey, onRefresh, children, ...search }: Props) {
  return <Page width={grouped ? "list" : "standard"}>
    {header}
    <FloatingSearch {...search}>
      <PullToRefresh scrollKey={scrollKey} onRefresh={onRefresh}
        className={cn("pds-page-scroll min-h-0 min-w-0 flex-1", grouped && "pds-grouped [--sticky-height:3.5rem]")}>
        {children}
      </PullToRefresh>
    </FloatingSearch>
  </Page>;
}

// The section bounds the sticky heading. Consumers own the row actions,
// persisted disclosure state and any list motion.
export function CollectionGroup({ label, accessibleName = label, description, count, kind, actions,
  contentRef, children, ...state }: {
  label: string; accessibleName?: string; description?: string; count: number; kind?: TaskSection["kind"];
  actions?: ReactNode;
  contentRef?: Ref<HTMLDivElement>; children: ReactNode;
} & DisclosureState) {
  if (kind === "flat") return <section aria-label={accessibleName} className="md:mx-4">
    <div ref={contentRef} className="md:divide-y md:divide-border/50">{children}</div>
  </section>;
  const single = kind === "status" && count === 1;
  return <Disclosure asChild defaultOpen {...state}>
    <section aria-label={accessibleName} className="overflow-clip bg-background md:mx-4">
      <div className="sticky top-(--pds-scroll-top) z-(--pds-layer-sticky) flex items-center bg-background">
        <h2 className="min-w-0 flex-1">
          <DisclosureTrigger asChild>
            <Button variant="ghost" className={cn("h-auto min-h-(--pds-touch) w-full justify-start px-4 py-1 text-left text-sm font-semibold text-foreground aria-expanded:bg-transparent aria-expanded:hover:bg-muted",
              single && "min-h-9 gap-1 text-muted-foreground")}>
              <ChevronRight aria-hidden="true" className="order-last size-3.5 group-aria-expanded/button:rotate-90" />
              {kind === "attention" && <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-warning" />}
              <span className="min-w-0">
                <span className="flex items-center gap-1.5">
                  <span className="truncate">{label}</span>
                  {!single && <span className="shrink-0 text-xs font-normal tabular-nums text-muted-foreground">· {count}</span>}
                </span>
                {description && <span className="block truncate text-xs font-normal text-muted-foreground">{description}</span>}
              </span>
            </Button>
          </DisclosureTrigger>
        </h2>
        {actions && <div className="flex shrink-0 items-center gap-1 pr-2">{actions}</div>}
      </div>
      <DisclosureContent ref={contentRef} className="md:divide-y md:divide-border/50">
        {children}
      </DisclosureContent>
    </section>
  </Disclosure>;
}
