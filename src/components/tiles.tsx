import {
  usePlayFromTile,
  type Folder,
  type ListedAlbum,
  type ListedArtist,
  type ListedPlaylist,
  type VideoEntry,
} from "../library";
import { useAlbumMenu } from "../editing/album-dialogs";
import { useArtistMenu } from "../editing/artist-dialogs";
import { usePlaylistMenu } from "../editing/playlist-dialogs";
import type { View } from "../lists/view";
import { counted, day, length, number } from "../words";
import { episodeLabel } from "../videos";
import { Cover, Mosaic } from "./cover";
import { TileGrid } from "./tile-grid";

interface Shown<T> {
  items: T[];
  rows?: number;
  main?: boolean;
  view?: View;
}

export function PlaylistTiles({ items, rows, main, view }: Shown<ListedPlaylist>) {
  const play = usePlayFromTile();
  const menu = usePlaylistMenu();
  return (
    <TileGrid
      rows={rows}
      main={main}
      view={view}
      items={items.map((playlist) => ({
        key: playlist.id,
        to: `/playlists/${playlist.id}`,
        picture: <Mosaic ids={playlist.cover_ids} className="aspect-square w-full rounded-lg" />,
        title: playlist.name,
        detail: counted(playlist.tracks_count, "song"),
        facts: [
          { name: "Songs", value: number(playlist.tracks_count) },
          { name: "Last played", value: day(playlist.last_played_at) },
        ],
        onPlay: playlist.tracks_count ? () => play.playlist(playlist.id) : undefined,
        menu: () => menu(playlist),
      }))}
    />
  );
}

export function ArtistTiles({ items, rows, main, view }: Shown<ListedArtist>) {
  const play = usePlayFromTile();
  const menu = useArtistMenu();
  return (
    <TileGrid
      rows={rows}
      main={main}
      view={view}
      items={items.map((artist) => ({
        key: artist.id,
        to: `/artists/${artist.id}`,
        picture: <Cover id={artist.cover_id} className="aspect-square w-full rounded-full" />,
        title: artist.name,
        detail: counted(artist.songs_count, artist.category === "podcast" ? "episode" : "song"),
        facts: [
          {
            name: "Songs",
            value: artist.category === "podcast" ? counted(artist.songs_count, "episode") : number(artist.songs_count),
          },
        ],
        onPlay: () => play.artist(artist.id),
        menu: () => menu(artist),
      }))}
    />
  );
}

export function AlbumTiles({ items, rows, main, view }: Shown<ListedAlbum>) {
  const play = usePlayFromTile();
  const menu = useAlbumMenu();
  return (
    <TileGrid
      rows={rows}
      main={main}
      view={view}
      items={items.map((album) => ({
        key: album.id,
        to: `/albums/${album.id}`,
        picture: <Cover id={album.cover_id} className="aspect-square w-full rounded-lg" />,
        title: album.title,
        detail: album.artist,
        facts: [
          { name: "Artist", value: album.artist },
          { name: "Year", value: String(album.year ?? "") },
          { name: "Songs", value: number(album.songs_count) },
          { name: "Added", value: day(album.added_at) },
        ],
        onPlay: () => play.album(album.id),
        menu: () => menu(album),
      }))}
    />
  );
}

// A video's picture, with how much of it was watched along its foot.
function VideoPicture({ video }: { video: VideoEntry }) {
  const watched = video.finished ? 1 : video.duration ? video.position / video.duration : 0;
  return (
    <span className="relative block overflow-hidden rounded-lg">
      <Cover id={video.cover_id} className="aspect-video w-full" />
      {watched > 0 && (
        <span className="absolute inset-x-0 bottom-0 block h-1 bg-media/60">
          <span className="block h-full bg-primary-strong" style={{ width: `${watched * 100}%` }} />
        </span>
      )}
    </span>
  );
}

const timeLeft = ({ duration, position }: VideoEntry) =>
  position > 0 && duration ? `${length(duration - position)} left` : "";
const howLong = (video: VideoEntry) => (video.finished ? "watched" : timeLeft(video) || length(video.duration ?? 0));

export function EpisodeTiles({ items }: Shown<VideoEntry>) {
  return (
    <TileGrid
      main
      shape="wide"
      items={items.map((video) => ({
        key: video.id,
        to: `/videos/${video.id}`,
        picture: <VideoPicture video={video} />,
        title: video.title,
        detail: [episodeLabel({ season: null, episode: video.episode }), howLong(video)].filter(Boolean).join(", "),
      }))}
    />
  );
}

export function VideoTiles({ items, rows, main, view }: Shown<VideoEntry>) {
  return (
    <TileGrid
      rows={rows}
      main={main}
      view={view}
      shape="wide"
      items={items.map((video) => ({
        key: video.id,
        to: `/videos/${video.id}`,
        picture: <VideoPicture video={video} />,
        title: video.title,
        detail: [video.folder_name ?? video.year, howLong(video)].filter(Boolean).join(", "),
        facts: [
          { name: "Year", value: String(video.year ?? "") },
          { name: "Length", value: video.duration ? length(video.duration) : "" },
          { name: "Watched", value: video.finished ? "Watched" : timeLeft(video) },
        ],
      }))}
    />
  );
}

const inFolder = ({ kind, videos_count }: Folder) => counted(videos_count, kind === "show" ? "episode" : "movie");

export function FolderTiles({ items, main, view }: Shown<Folder>) {
  return (
    <TileGrid
      main={main}
      view={view}
      shape="wide"
      items={items.map((folder) => ({
        key: folder.id,
        to: `/shows/${folder.id}`,
        picture: <Cover id={folder.cover_id} className="aspect-video w-full rounded-lg" />,
        title: folder.name,
        detail: inFolder(folder),
        facts: [{ name: "Videos", value: inFolder(folder) }],
      }))}
    />
  );
}
