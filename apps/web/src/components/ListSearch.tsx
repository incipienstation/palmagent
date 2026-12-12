import type { ReactNode } from "react";
import { SearchField, type SearchFieldProps } from "./SearchField";

// Keep one input mounted as its layout moves between mobile and desktop.
export function ListSearch({ action, ...search }: SearchFieldProps & { action?: ReactNode }) {
  return <form role="search" aria-label={search.label} className="order-last flex shrink-0 items-center gap-2 px-4 pt-3 pb-[max(12px,var(--safe-bottom))] md:order-first md:py-2"
    onSubmit={event => { event.preventDefault(); search.inputRef.current?.blur(); }}>
    <SearchField {...search} className="flex-1" />
    {action}
  </form>;
}
