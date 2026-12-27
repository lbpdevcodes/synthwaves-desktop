import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServer } from "./lib/context";
import { useLibrary } from "./library";

interface Change {
  ids: number[];
  add: boolean;
}

// Which songs are favorites, and what changes it. The heart turns at once, and turns back if the server
// never took it.
export function useFavorites() {
  const server = useServer();
  const client = useQueryClient();
  const { favorites } = useLibrary();
  const { data: ids = [] } = useQuery(favorites);

  const change = useMutation({
    // Offline, it fails at once rather than waiting to surprise somebody later.
    networkMode: "always",
    mutationFn: ({ ids, add }: Change) =>
      Promise.all(ids.map((id) => server.change(add ? "PUT" : "DELETE", `/web/favorites/${id}`))),
    onMutate: async ({ ids, add }) => {
      await client.cancelQueries({ queryKey: favorites.queryKey });
      const before = client.getQueryData(favorites.queryKey);
      client.setQueryData(favorites.queryKey, (now = []) => {
        const others = now.filter((id) => !ids.includes(id));
        return add ? [...others, ...ids] : others;
      });
      return { before };
    },
    onError: (_error, _change, context) => client.setQueryData(favorites.queryKey, context?.before),
    onSettled: () =>
      Promise.all(
        [["favorites"], ["playlists"], ["playlist", "favorites"]].map((queryKey) =>
          client.invalidateQueries({ queryKey }),
        ),
      ),
  });

  const has = (id: number) => ids.includes(id);
  return {
    has,
    // Only the songs it changes anything for, each once.
    set: (songs: number[], add: boolean) =>
      change.mutate({ ids: [...new Set(songs)].filter((id) => has(id) !== add), add }),
  };
}

export function useFavorite(trackId: number) {
  const favorites = useFavorites();
  const favorite = favorites.has(trackId);
  return { favorite, toggle: () => favorites.set([trackId], !favorite) };
}
