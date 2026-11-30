import autoAnimate from "@formkit/auto-animate";
import type { TaskState } from "@palmagent/shared";
import { useEffect, useEffectEvent, useLayoutEffect, useState, useSyncExternalStore } from "react";

const duration = 160;
const motionPreference = matchMedia("(prefers-reduced-motion: reduce)");
function subscribeMotion(change: () => void) {
  motionPreference.addEventListener("change", change);
  return () => motionPreference.removeEventListener("change", change);
}

export function useTaskRowMotion(tasks: TaskState[], open: boolean) {
  const reduced = useSyncExternalStore(subscribeMotion, () => motionPreference.matches);
  const enabled = open && !reduced;
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (!container || !enabled) return;
    const controller = autoAnimate(container, { duration, easing: "ease-out", animations: { add: false, remove: false } });
    return () => controller.destroy?.();
  }, [container, enabled]);

  const [order, setOrder] = useState(() => tasks.map(task => task.taskId));
  let rows = tasks;
  if (order.length !== tasks.length || tasks.some((task, i) => task.taskId !== order[i])) {
    const byId = new Map(tasks.map(task => [task.taskId, task]));
    if (enabled && order.length === tasks.length && order.every(id => byId.has(id))) {
      rows = order.map(id => byId.get(id)!);
    } else {
      // Changes in group membership, including search results, take effect immediately.
      setOrder(tasks.map(task => task.taskId));
    }
  }

  // A burst of activity gets one move to the latest order. Row content stays live.
  const commitOrder = useEffectEvent(() => setOrder(tasks.map(task => task.taskId)));
  const pending = rows !== tasks;
  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(commitOrder, duration);
    return () => clearTimeout(timer);
  }, [pending]);

  return { rows, ref: setContainer };
}
