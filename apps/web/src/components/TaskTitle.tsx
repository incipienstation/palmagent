import { createContext, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { taskTitle, type TaskState } from "@palmagent/shared";

// Spend a second line only on different titles that start alike.
const SharedStarts = createContext<ReadonlySet<string>>(new Set());
const startOf = (title: string) => title.slice(0, 10);

export function TaskTitleGroup({ tasks, children }: { tasks: TaskState[]; children: ReactNode }) {
  const shared = useMemo(() => {
    const first = new Map<string, string>();
    const repeated = new Set<string>();
    for (const task of tasks) {
      const title = taskTitle(task);
      const start = startOf(title);
      if (first.has(start) && first.get(start) !== title) repeated.add(start);
      first.set(start, title);
    }
    return repeated;
  }, [tasks]);
  return <SharedStarts.Provider value={shared}>{children}</SharedStarts.Provider>;
}

function DistinctTitle({ title }: { title: string }) {
  const split = useMemo(() => {
    const segments = Array.from(new Intl.Segmenter().segment(title));
    // For very long names keep the distinguishing suffix in view.
    if (segments.length <= 40) return 0;
    const tail = segments.slice(-8);
    const space = tail.slice(0, 5).find(part => part.segment === " ");
    return space?.index ?? tail[0].index;
  }, [title]);
  if (!split) return <span className="line-clamp-2 wrap-anywhere whitespace-normal break-keep">{title}</span>;
  return <span className="flex min-w-0">
    <span className="sr-only">{title}</span>
    <span aria-hidden className="truncate">{title.slice(0, split)}</span>
    <span aria-hidden className="max-w-[48%] shrink-0 truncate whitespace-pre">{title.slice(split)}</span>
  </span>;
}

/** Animate a changed provider label only while this task is already on screen. */
export function TaskTitle({ task, singleLine }: { task: TaskState; singleLine?: boolean }) {
  const title = taskTitle(task);
  const shared = useContext(SharedStarts);
  const provider = !task.title?.trim() && !!task.providerTitle?.trim();
  const previous = useRef({ id: task.taskId, title });
  const [prefix, setPrefix] = useState<string | null>(null);

  useLayoutEffect(() => {
    const changed = previous.current.id === task.taskId && previous.current.title !== title;
    previous.current = { id: task.taskId, title };
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    if (!changed || !provider || motion.matches) {
      setPrefix(null);
      return;
    }

    // Reveal whole graphemes so combining characters and emoji stay together.
    const ends: number[] = [];
    for (const { index, segment } of new Intl.Segmenter().segment(title)) {
      ends.push(index + segment.length);
      if (ends.length === 64) break;
    }
    const start = performance.now();
    const duration = Math.min(700, ends.length * 32);
    let frame = 0;
    function tick(now: number) {
      if (motion.matches || now - start >= duration) { setPrefix(null); return; }
      const count = Math.floor((now - start) / duration * ends.length);
      setPrefix(title.slice(0, ends[count - 1] ?? 0));
      frame = requestAnimationFrame(tick);
    }
    tick(start);
    return () => cancelAnimationFrame(frame);
  }, [task.taskId, provider, title]);

  if (prefix === null && singleLine && shared.has(startOf(title))) return <DistinctTitle title={title} />;
  if (prefix === null) return <>{title}</>;
  return <><span className="sr-only">{title}</span><span aria-hidden="true">{prefix}<span className="invisible">{title.slice(prefix.length)}</span></span></>;
}
