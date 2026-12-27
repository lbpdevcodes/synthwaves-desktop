import { useQueryClient, type QueryKey } from "@tanstack/react-query";
import { useServer } from "../lib/context";
import type { ListedPlaylist } from "../library";

// A playlist somebody made. Favorites is only listed as one.
export type OwnId = Exclude<ListedPlaylist["id"], "favorites">;
export const isOwn = (id: ListedPlaylist["id"]): id is OwnId => id !== "favorites";

export const at = (id: OwnId) => `/api/v1/playlists/${id}`;

export function usePlaylistEdits() {
  const server = useServer();
  const client = useQueryClient();
  // Playlists show in more places than their own pages. Which entries are where is only for editing.
  const readAgain = () =>
    Promise.all(
      [["playlists"], ["playlist"], ["entries"], ["home"], ["search"]].map((queryKey: QueryKey) =>
        client.invalidateQueries({ queryKey }),
      ),
    );
  // Each caller knows what the server says of its own change.
  const change = async <T = void>(...asked: Parameters<typeof server.change>) => {
    const answer = await server.change(...asked);
    void readAgain();
    return answer as T;
  };
  return {
    create: (name: string, songs: number[]) =>
      change<{ id: OwnId }>("POST", "/api/v1/playlists", { playlist: { name }, track_ids: songs }),
    rename: (id: OwnId, name: string) => change("PUT", at(id), { playlist: { name } }),
    remove: (id: OwnId) => change("DELETE", at(id)),
    // Gives back how many weren't in it yet.
    add: async (id: OwnId, songs: number[]) =>
      (await change<{ added: number }>("POST", `${at(id)}/tracks`, { track_ids: songs })).added,
    merge: (from: OwnId, into: OwnId) => change("POST", `${at(into)}/merge`, { source_playlist_id: from }),
  };
}
