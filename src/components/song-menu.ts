import { useNavigate } from "react-router";
import { useDownloads } from "../downloads";
import { useFavorites } from "../favorites";
import { hasCommandKey } from "../lib/platform";
import { usePlaySongs } from "../library";
import { usePlayer } from "../player/player";
import type { ListedTrack } from "../player/queue";
import type { MenuItem } from "./menu";

interface SongEdits {
  add(): void;
  // Only in a playlist somebody made.
  takeOut?(): void;
  editOne(): void;
  remove(): void;
}

// What can be done with the chosen songs. `onPlay` plays the list from the one, when there is one.
export function useSongMenu() {
  const player = usePlayer();
  const play = usePlaySongs();
  const favorites = useFavorites();
  const downloads = useDownloads();
  const navigate = useNavigate();

  return (songs: ListedTrack[], onPlay: () => void, edit: SongEdits): MenuItem[] => {
    const [first] = songs;
    if (!first) return [];
    const heard = songs.some((song) => song.has_audio);
    const ids = songs.map(({ id }) => id);
    const loved = ids.every(favorites.has);
    const same = (key: "artist_id" | "album_id") => songs.every((song) => song[key] === first[key]);
    return [
      ...(heard
        ? [
            { name: "Play", onPick: () => (songs.length > 1 ? play.inOrder(songs) : onPlay()) },
            { name: "Play next", onPick: () => player.addNext(songs) },
            { name: "Add to queue", onPick: () => player.addLast(songs) },
          ]
        : []),
      {
        name: loved ? "Remove from Favorites" : "Add to Favorites",
        apart: heard,
        onPick: () => favorites.set(ids, !loved),
      },
      { name: "Add to playlist…", keys: hasCommandKey ? "⇧⌘A" : "Ctrl+Shift+A", onPick: edit.add },
      ...(!heard
        ? []
        : downloads.standing(songs) === "not here"
          ? [{ name: "Download", onPick: () => void downloads.add(songs) }]
          : [
              {
                name: songs.length > 1 ? "Remove downloads" : "Remove download",
                onPick: () => void downloads.remove(ids),
              },
            ]),
      ...(edit.takeOut
        ? [{ name: "Remove from playlist…", keys: hasCommandKey ? "⌫" : "Del", onPick: edit.takeOut }]
        : []),
      ...(same("artist_id")
        ? [{ name: "Go to artist", apart: true, onPick: () => void navigate(`/artists/${first.artist_id}`) }]
        : []),
      ...(same("album_id")
        ? [
            {
              name: "Go to album",
              apart: !same("artist_id"),
              onPick: () => void navigate(`/albums/${first.album_id}`, { state: { song: first.id } }),
            },
          ]
        : []),
      ...(songs.length === 1
        ? [{ name: "Edit…", keys: hasCommandKey ? "⌘I" : "Ctrl+I", apart: true, onPick: edit.editOne }]
        : []),
      { name: "Delete from library…", apart: songs.length > 1, onPick: edit.remove },
    ];
  };
}
