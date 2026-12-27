import type { Server } from "../lib/server";
import type { ListedTrack } from "../player/queue";

// A song's place in a playlist. A playlist can hold a song twice, so taking one out or moving it goes by
// this, and never by the song.
export interface Entry {
  playlist_track_id: number;
  track: { id: number };
}

interface Page {
  tracks: Entry[];
  pagination: { total_pages: number };
}

// All of them, in order.
export async function readEntries(server: Server, playlist: number): Promise<Entry[]> {
  const read = (page: number) => server.read<Page>(`/api/v1/playlists/${playlist}?per_page=100&page=${page}`);
  const first = await read(1);
  const rest = await Promise.all(
    Array.from({ length: first.pagination.total_pages - 1 }, (_, index) => read(index + 2)),
  );
  return [first, ...rest].flatMap(({ tracks }) => tracks);
}

// The playlist was changed elsewhere, so the rows on screen are not its rows any more.
export const CHANGED = { kind: "changed" };

export function checkShown(entries: Entry[], shown: ListedTrack[]) {
  const same = entries.length === shown.length && entries.every(({ track }, row) => track.id === shown[row]!.id);
  if (!same) throw CHANGED;
}
