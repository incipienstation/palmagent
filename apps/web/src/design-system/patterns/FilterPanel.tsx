import { useRef, useState, type ReactNode, type RefObject } from "react";
import { SlidersHorizontal, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, IconButton } from "@/components/ui/button";
import { FieldGroup } from "@/components/ui/field";
import { Drawer, DrawerBody, DrawerContent, DrawerFooter, DrawerDescription, DrawerHeader, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";

export type ActiveFilter = { name: string; label: ReactNode; clear(): void };
type Filters = { trigger: RefObject<HTMLButtonElement | null>; filters: ActiveFilter[] };

// Changes apply immediately. A single active set drives the count, chips and reset.
export function FilterPanel({ title, description, trigger, filters, children }: Filters & {
  title: string; description: ReactNode; children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const close = useRef<HTMLButtonElement>(null);
  const activeCount = filters.length;
  return <Drawer open={open} onOpenChange={setOpen}>
    <DrawerTrigger asChild>
      <IconButton ref={trigger} variant={activeCount ? "secondary" : "ghost"} className="relative"
        title="Filters" aria-label={activeCount ? `Filters, ${activeCount} active` : "Filters"}>
        <SlidersHorizontal />
        {activeCount > 0 && <Badge className="absolute -top-0.5 -right-0.5 size-4 p-0" aria-hidden="true">{activeCount}</Badge>}
      </IconButton>
    </DrawerTrigger>
    <DrawerContent className="max-w-lg" onOpenAutoFocus={event => { event.preventDefault(); close.current?.focus(); }}>
      <DrawerHeader><DrawerTitle closeRef={close} closeLabel="Close filters">{title}</DrawerTitle>
        <DrawerDescription>{description}</DrawerDescription>
      </DrawerHeader>
      <DrawerBody><FieldGroup>{children}</FieldGroup></DrawerBody>
      <DrawerFooter>
        {activeCount > 0 && <Button variant="ghost" onClick={() => { filters.forEach(filter => filter.clear()); close.current?.focus(); }}>Clear all filters</Button>}
        <Button onClick={() => setOpen(false)}>Done</Button>
      </DrawerFooter>
    </DrawerContent>
  </Drawer>;
}

export function FilterChips({ filters, trigger }: Filters) {
  if (!filters.length) return null;
  function clear(items: ActiveFilter[]) {
    items.forEach(filter => filter.clear());
    trigger.current?.focus();
  }
  return <div className="flex min-w-0 flex-wrap items-center gap-2">
    {filters.map(filter => <Button type="button" key={filter.name} variant="secondary" shape="pill" className="min-w-0 max-w-full"
      aria-label={`Clear ${filter.name} filter`} onClick={() => clear([filter])}>
      <span className="truncate">{filter.label}</span><X data-icon="inline-end" />
    </Button>)}
    {filters.length > 1 && <Button type="button" variant="ghost" shape="pill" onClick={() => clear(filters)}>Clear all filters</Button>}
  </div>;
}
