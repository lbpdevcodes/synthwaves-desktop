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
import { counted, length } from "../words";
import { episodeLabel } from "../videos";
import { Cover, Mosaic } from "./cover";
import { TileGrid } from "./tile-grid";

interface Shown<T> {
  items: T[];
  rows?: number;
  main?: boolean;
}

export function PlaylistTiles({ items, rows, main }: Shown<ListedPlaylist>) {
  const play = usePlayFromTile();
  const menu = usePlaylistMenu();
  return (
    <TileGrid
      rows={rows}
      main={main}
      items={items.map((playlist) => ({
        key: playlist.id,
        to: `/playlists/${playlist.id}`,
        picture: <Mosaic ids={playlist.cover_ids} className="aspect-square w-full rounded-lg" />,
        title: playlist.name,
        detail: counted(playlist.tracks_count, "song"),
        onPlay: playlist.tracks_count ? () => play.playlist(playlist.id) : undefined,
        menu: () => menu(playlist),
      }))}
    />
  );
}

export function ArtistTiles({ items, rows, main }: Shown<ListedArtist>) {
  const play = usePlayFromTile();
  const menu = useArtistMenu();
  return (
    <TileGrid
      rows={rows}
      main={main}
      items={items.map((artist) => ({
        key: artist.id,
        to: `/artists/${artist.id}`,
        picture: <Cover id={artist.cover_id} className="aspect-square w-full rounded-full" />,
        title: artist.name,
        detail: counted(artist.songs_count, artist.category === "podcast" ? "episode" : "song"),
        onPlay: () => play.artist(artist.id),
        menu: () => menu(artist),
      }))}
    />
  );
}

export function AlbumTiles({ items, rows, main }: Shown<ListedAlbum>) {
  const play = usePlayFromTile();
  const menu = useAlbumMenu();
  return (
    <TileGrid
      rows={rows}
      main={main}
      items={items.map((album) => ({
        key: album.id,
        to: `/albums/${album.id}`,
        picture: <Cover id={album.cover_id} className="aspect-square w-full rounded-lg" />,
        title: album.title,
        detail: album.artist,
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

const howLong = ({ duration, position, finished }: VideoEntry) => {
  if (finished) return "watched";
  return position > 0 && duration ? `${length(duration - position)} left` : length(duration ?? 0);
};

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

export function VideoTiles({ items, rows, main }: Shown<VideoEntry>) {
  return (
    <TileGrid
      rows={rows}
      main={main}
      shape="wide"
      items={items.map((video) => ({
        key: video.id,
        to: `/videos/${video.id}`,
        picture: <VideoPicture video={video} />,
        title: video.title,
        detail: [video.folder_name ?? video.year, howLong(video)].filter(Boolean).join(", "),
      }))}
    />
  );
}

export function FolderTiles({ items, main }: Shown<Folder>) {
  return (
    <TileGrid
      main={main}
      shape="wide"
      items={items.map((folder) => ({
        key: folder.id,
        to: `/shows/${folder.id}`,
        picture: <Cover id={folder.cover_id} className="aspect-video w-full rounded-lg" />,
        title: folder.name,
        detail: counted(folder.videos_count, folder.kind === "show" ? "episode" : "movie"),
      }))}
    />
  );
}
