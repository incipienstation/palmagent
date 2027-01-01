import { useBackLayer } from "@/shared/ui/interaction/useBackLayer";
import { useCallback, useContext, useLayoutEffect, useRef, type ReactNode, type Ref, type RefCallback } from "react";
import { DetailList } from "./DetailList";
import { NavigationPanel, NavigationTarget } from "./NavigationPanel";

// Routes own selection. Remember the actual elements so Back also works when
// the originating row was unmounted and recreated in a filtered list.
export function useListDetailNavigation(selected?: string, { docked = false, enabled = true } = {}) {
  const previous = useRef({ selected, docked });
  const entries = useRef(new Map<string, HTMLElement>());
  const overviewRef = useRef<HTMLHeadingElement>(null);
  const detail = useRef<HTMLElement | null>(null);
  const list = useRef<HTMLDivElement | null>(null);
  const transfer = useRef(false);
  const entryRef = (id: string) => (node: HTMLElement | null) => {
    if (node) entries.current.set(id, node);
    else entries.current.delete(id);
  };
  const detailRef = useCallback((node: HTMLElement | null) => {
    if (!node && detail.current && detail.current === document.activeElement) transfer.current = true;
    detail.current = node;
  }, []);
  const listRef = useCallback((node: HTMLDivElement | null) => {
    if (!node && list.current?.contains(document.activeElement)) transfer.current = true;
    list.current = node;
  }, []);

  useLayoutEffect(() => {
    const last = previous.current;
    previous.current = { selected, docked };
    const lostFocus = transfer.current;
    const fromList = list.current?.contains(document.activeElement);
    transfer.current = false;
    if (!enabled) return;
    if (!docked && selected && (last.selected !== selected || (last.docked && (lostFocus || fromList)))) {
      detail.current?.focus({ preventScroll: true });
    } else if ((!docked && !selected && last.selected) || (docked && !last.docked && lostFocus)) {
      const id = selected ?? last.selected;
      const origin = id && entries.current.get(id);
      const current = list.current?.querySelector<HTMLElement>('[aria-current="page"]:not(:disabled)');
      (origin || current || overviewRef.current)?.focus({ preventScroll: true });
    }
  }, [selected, docked, enabled]);
  return { listRef, detailRef, entryRef, overviewRef };
}

type Back = {
  back: boolean; backLabel: string; onBack(): void;
  backRef: RefCallback<HTMLButtonElement>; titleRef: Ref<HTMLHeadingElement>;
};

// A workspace hosts its list in the secondary sidebar and owns the overview in the main pane.
// Standalone panels keep both slots mounted, including a draft in the detail.
export function ListDetail({ selected, backLabel, onBack, list, children, scrollKey, split }: {
  selected?: string; backLabel: string; onBack(): void; list: ReactNode;
  children(back: Back): ReactNode; scrollKey?: string; split?: boolean;
}) {
  const target = useContext(NavigationTarget);
  const docked = split ?? !!target;
  useBackLayer(split === undefined && !docked && !!selected, onBack);
  const { listRef, detailRef, overviewRef } = useListDetailNavigation(selected, { docked });
  const props = { ref: listRef, scrollKey, activeId: selected };
  const content = children({ back: !!selected && !docked, backLabel, onBack, backRef: detailRef, titleRef: overviewRef });
  if (split === undefined) return <>
    <NavigationPanel {...props}>{list}</NavigationPanel>
    {content}
  </>;
  return <>
    <div hidden={!split && !!selected} className="flex min-w-0 flex-1 flex-col data-split:border-r" data-split={split || undefined}>
      <DetailList {...props}>{list}</DetailList>
    </div>
    <div hidden={!split && !selected} className="flex min-w-0 flex-1 flex-col">{content}</div>
  </>;
}
