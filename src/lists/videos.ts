import type { Folder, Movie } from "../library";

export const KINDS = ["any", "show", "movie", "collection"] as const;
export const WATCHED = ["any", "no", "yes"] as const;
export const ORDERS = ["added", "title", "year"] as const;
export type Order = (typeof ORDERS)[number];

// What the videos page was asked to show.
export interface Wanted {
  kind: (typeof KINDS)[number];
  // As the server files it, or null for any.
  genre: string | null;
  watched: (typeof WATCHED)[number];
}

export const ANY: Wanted = { kind: "any", genre: null, watched: "any" };
export const narrows = ({ kind, genre, watched }: Wanted): boolean =>
  kind !== "any" || genre !== null || watched !== "any";

const fits = ({ genre, watched }: Wanted, genres: string[] | undefined, seen: boolean | null) =>
  (genre === null || (genres ?? []).includes(genre)) && (watched === "any" || seen === (watched === "yes"));

const names = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const byTitle = (a: Movie, b: Movie) => names.compare(a.title, b.title);
// Newest first. What isn't known comes last, and movies that are the same go by title.
const IN_ORDER: Record<Order, (a: Movie, b: Movie) => number> = {
  title: byTitle,
  year: (a, b) => (b.year ?? 0) - (a.year ?? 0) || byTitle(a, b),
  added: (a, b) => (b.added_at ?? "").localeCompare(a.added_at ?? "") || byTitle(a, b),
};

export const moviesFor = (movies: Movie[], wanted: Wanted, order: Order): Movie[] =>
  wanted.kind === "any" || wanted.kind === "movie"
    ? movies.filter(({ genres, finished }) => fits(wanted, genres, finished)).sort(IN_ORDER[order])
    : [];

// A show or a collection is watched once all of it is. An older server doesn't say, so there it is neither.
export const foldersFor = (folders: Folder[], wanted: Wanted): Folder[] =>
  folders.filter(
    ({ kind, genres, finished_count, videos_count }) =>
      (wanted.kind === "any" || wanted.kind === kind) &&
      fits(wanted, genres, finished_count === undefined ? null : finished_count >= videos_count),
  );

export const genresOf = (folders: Folder[], movies: Movie[]): string[] =>
  [...new Set([...folders, ...movies].flatMap(({ genres }) => genres ?? []))].sort(names.compare);

// Whole rows in a grid of two, three, four, six or eight.
const PAGE = 48;

// One page of a list. Asked for one past either end, it gives the nearest there is.
export function pageOf<T>(items: T[], asked: number) {
  const pages = Math.max(1, Math.ceil(items.length / PAGE));
  const page = Math.min(Math.max(Math.trunc(asked) || 1, 1), pages);
  const start = (page - 1) * PAGE;
  const shown = items.slice(start, start + PAGE);
  return { items: shown, page, pages, from: start + 1, to: start + shown.length, total: items.length };
}

const ALL_NAMED = 7;

// The pages to name, with null for those left out between: 1 … 9 10 11 … 20.
export function pagesShown(page: number, pages: number): (number | null)[] {
  const every = Array.from({ length: pages }, (_, index) => index + 1);
  if (pages <= ALL_NAMED) return every;
  const middle = Math.min(Math.max(page, 2), pages - 1);
  const near = every.filter((one) => one === 1 || one === pages || Math.abs(one - middle) <= 1);
  return near.flatMap((one, index) => (index > 0 && one - near[index - 1]! > 1 ? [null, one] : [one]));
}
