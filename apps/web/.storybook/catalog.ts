import { pages } from "../src/design-system/catalog.ts";

export const catalog = new Map<string, { name: string; section: string; rank: number }>(
  pages.map(({ id, name, section }, rank) => [id, { name, section, rank }]),
);

export function sortCatalog(a: { id: string }, b: { id: string }) {
  return (catalog.get(a.id)?.rank ?? catalog.size) - (catalog.get(b.id)?.rank ?? catalog.size);
}

export function checkCatalog(entries: Record<string, { title: string; name: string; type: string }>) {
  const misplaced = pages.filter(({ id, section, name }) => {
    const entry = entries[id];
    return entry?.type !== "story" || entry.title !== "PDS/" + section || entry.name !== name;
  });
  const unlisted = Object.entries(entries).filter(([id, entry]) => entry.type === "story" && !catalog.has(id));
  if (catalog.size !== pages.length || misplaced.length || unlisted.length) {
    throw new Error("Check the PDS catalog for duplicates, missing links or moved examples\n" +
      [...misplaced.map(p => p.id), ...unlisted.map(([id]) => id)].join("\n"));
  }
}
