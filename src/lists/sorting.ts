export type Column = "title" | "artist" | "album" | "duration";

export interface Sort {
  by: Column;
  down: boolean;
}

type Sortable = Record<"title" | "artist" | "album", string> & { duration: number | null };

// As a person files names: "Track 2" before "Track 10", and no notice of case or accents.
const names = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

// Those that are the same keep the list's own order, and an unknown length is last either way.
export function sorted<T extends Sortable>(songs: T[], sort: Sort | null): T[] {
  if (!sort) return songs;
  const { by, down } = sort;
  const way = down ? -1 : 1;
  return [...songs].sort((a, b) => {
    if (by !== "duration") return way * names.compare(a[by], b[by]);
    if (a.duration === null || b.duration === null) return Number(a.duration === null) - Number(b.duration === null);
    return way * (a.duration - b.duration);
  });
}

// What a click on a column does: up, then down, then the list's own order again.
export function nextSort(sort: Sort | null, by: Column): Sort | null {
  if (sort?.by !== by) return { by, down: false };
  return sort.down ? null : { by, down: true };
}
