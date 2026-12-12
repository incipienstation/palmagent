// Refine only the labels that still collide. The most specific difference goes
// first so it stays visible when a narrow row truncates the end of the detail.
export function duplicateLabels<T>(items: readonly T[], id: (item: T) => string, title: (item: T) => string,
  ...qualifiers: ((item: T) => string)[]) {
  const details = new Map<string, string>();
  let pending = items;
  for (const qualify of [...qualifiers, (item: T) => id(item).slice(-6)]) {
    const groups = new Map<string, T[]>();
    for (const item of pending) {
      const label = title(item).trim().toLocaleLowerCase() + "\n" + (details.get(id(item)) ?? "");
      const group = groups.get(label);
      if (group) group.push(item);
      else groups.set(label, [item]);
    }
    const collisions: T[] = [];
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      for (const item of group) {
        const previous = details.get(id(item));
        const detail = qualify(item);
        details.set(id(item), previous ? detail + " · " + previous : detail);
        collisions.push(item);
      }
    }
    if (!collisions.length) break;
    pending = collisions;
  }
  return details;
}
