import { useKept } from "../lib/preference";

export const VIEWS = ["grid", "list"] as const;
export type View = (typeof VIEWS)[number];

const isView = (value: unknown): value is View => VIEWS.some((view) => view === value);

// Covers or rows: one choice for albums, artists, playlists and videos. The page asks and hands it down,
// so the shelves beside a page's own list stay covers.
export const useView = () => useKept<View>("view", "grid", isView);
