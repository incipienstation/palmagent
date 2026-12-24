// Only add a field when it separates rows that are still tied. Keep the most
// specific difference first so it survives truncation on narrow screens.
export function duplicateLabels<T>(items: readonly T[], id: (item: T) => string, title: (item: T) => string,
  ...qualifiers: ((item: T) => string)[]) {
  const details = new Map<string, string[]>();
  const fields = [(item: T) => title(item).trim().toLocaleLowerCase(), ...qualifiers,
    (item: T) => id(item).slice(-6), id];
  function refine(group: readonly T[], depth: number) {
    if (group.length < 2 || depth === fields.length) return;
    const buckets = new Map<string, T[]>();
    for (const item of group) {
      const value = fields[depth](item);
      const bucket = buckets.get(value);
      if (bucket) bucket.push(item);
      else buckets.set(value, [item]);
    }
    for (const [value, bucket] of buckets) {
      if (depth > 0 && buckets.size > 1) {
        for (const item of bucket) details.set(id(item), [value, ...(details.get(id(item)) ?? [])]);
      }
      refine(bucket, depth + 1);
    }
  }
  refine(items, 0);
  return details;
}
