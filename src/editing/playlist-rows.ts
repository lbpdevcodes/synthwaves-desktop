import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useServer } from "../lib/context";
import type { Server } from "../lib/server";
import type { Playlist } from "../library";
import type { ListedTrack } from "../player/queue";
import { CHANGED, checkShown, readEntries } from "./entries";
import { useOverThePage } from "./over-the-page";
import { at, type OwnId } from "./playlists";

// Edits on their way to the server: the songs before the first of them, and the rows wanted now, in
// order, each as its place among those.
interface Saving {
  songs: ListedTrack[];
  wanted: number[];
}

const savings = new WeakMap<QueryClient, Map<OwnId, Saving>>();
const savingsOf = (client: QueryClient) => {
  const known = savings.get(client) ?? new Map<OwnId, Saving>();
  savings.set(client, known);
  return known;
};

const sameRows = (a: ListedTrack[], b: ListedTrack[]) =>
  a.length === b.length && a.every(({ id }, row) => id === b[row]!.id);

// Taking songs out of a playlist and putting them in another order. The list changes at once. What is
// asked for while an edit is on its way goes together after it, so a held key doesn't send every step.
// When one fails, the list goes back to the server's.
export function usePlaylistRows(id: OwnId) {
  const server = useServer();
  const client = useQueryClient();
  const { tellTrouble } = useOverThePage();
  const shown = { queryKey: ["playlist", String(id)] };
  const known = { queryKey: ["entries", id] };

  const save = async (saving: Saving) => {
    try {
      const entries = await client.fetchQuery({
        ...known,
        queryFn: () => readEntries(server, id),
        staleTime: Infinity,
      });
      checkShown(entries, saving.songs);
      const saved = await send(
        server,
        id,
        entries.map((entry) => entry.playlist_track_id),
        saving,
      );
      client.setQueryData(
        known.queryKey,
        saved.map((row) => entries[row]!),
      );
      savingsOf(client).delete(id);
      for (const name of ["playlists", "home"]) void client.invalidateQueries({ queryKey: [name] });
    } catch (error) {
      savingsOf(client).delete(id);
      tellTrouble(error);
      client.removeQueries(known);
      void client.invalidateQueries(shown);
    }
  };

  // `rows` are the ones that stay, in their new order.
  const change = (songs: ListedTrack[], rows: number[]) => {
    const saving = savingsOf(client).get(id);
    const expected = saving?.wanted.map((row) => saving.songs[row]!);
    if (expected && !sameRows(expected, songs)) {
      tellTrouble(CHANGED);
      return void client.invalidateQueries(shown);
    }
    // Shown before anything is waited for, since the next key acts on what is shown. An answer still on
    // its way is older than that.
    void client.cancelQueries(shown, { revert: false });
    client.setQueryData<Playlist>(shown.queryKey, (now) => now && { ...now, tracks: rows.map((row) => songs[row]!) });
    if (saving) {
      saving.wanted = rows.map((row) => saving.wanted[row]!);
      return;
    }
    const begun = { songs, wanted: rows };
    savingsOf(client).set(id, begun);
    void save(begun);
  };

  return {
    // `order` has each row's old place.
    reorder: change,
    takeOut: (songs: ListedTrack[], out: ReadonlySet<number>) =>
      change(
        songs,
        [...songs.keys()].filter((row) => !out.has(row)),
      ),
  };
}

// Until the server has what is wanted, which can change meanwhile. Gives back the rows it has then.
async function send(server: Server, id: OwnId, entries: number[], saving: Saving): Promise<number[]> {
  let saved = [...entries.keys()];
  while (saved !== saving.wanted) {
    const { wanted } = saving;
    const staying = new Set(wanted);
    // One at a time: each moves the ones after it up.
    for (const row of saved) if (!staying.has(row)) await server.change("DELETE", `${at(id)}/tracks/${entries[row]}`);
    const left = saved.filter((row) => staying.has(row));
    if (left.some((row, place) => row !== wanted[place]))
      await server.change("PUT", `${at(id)}/track_order`, { playlist_track_ids: wanted.map((row) => entries[row]) });
    saved = wanted;
  }
  return saved;
}
