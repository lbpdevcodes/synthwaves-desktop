import { useQuery } from "@tanstack/react-query";
import { Link, useLocation, useParams } from "react-router";
import { IconButton } from "../components/buttons";
import { Cover, Mosaic } from "../components/cover";
import { Dialog } from "../components/dialog";
import { DownloadButton } from "../components/download";
import { PinIcon } from "../components/icons";
import { MoreButton } from "../components/more-button";
import { ListHeader, Loaded, Note, Shelf } from "../components/page";
import { SongTable } from "../components/song-table";
import { AlbumTiles } from "../components/tiles";
import { useOverThePage } from "../editing/over-the-page";
import { useAlbumMenu } from "../editing/album-dialogs";
import { useArtistMenu } from "../editing/artist-dialogs";
import { usePlaylistMenu } from "../editing/playlist-dialogs";
import { usePlaylistRows } from "../editing/playlist-rows";
import { isOwn, type OwnId } from "../editing/playlists";
import { usePins } from "../frame/pins";
import { useLibrary } from "../library";
import type { ListedTrack } from "../player/queue";
import { counted, MENU_PRESS, songsAndLength } from "../words";

const PICTURE = "size-40 rounded-xl shadow-xl shadow-media/40";

const firstCovers = (songs: ListedTrack[]) =>
  [...new Set(songs.flatMap(({ cover_id }) => (cover_id === null ? [] : [cover_id])))].slice(0, 4);

export function AlbumPage() {
  // Coming for another of its songs opens the list again.
  const { key } = useLocation();
  const album = useQuery(useLibrary().album(useParams().id!));
  const menu = useAlbumMenu();
  return (
    <Loaded query={album} what="this album" whole>
      {({ id, title, artist, artist_id, year, cover_id, songs }) => (
        <>
          <ListHeader
            picture={<Cover id={cover_id} className={PICTURE} />}
            title={title}
            detail={
              <>
                <Link to={`/artists/${artist_id}`} className="text-interactive hover:underline">
                  {artist}
                </Link>
                {year ? `, ${year}` : ""}. {songsAndLength(songs)}
              </>
            }
            songs={songs}
            beside={
              <>
                <DownloadButton songs={songs} />
                <MoreButton items={() => menu({ id, title, artist, artist_id, cover_id })} />
              </>
            }
          />
          {songs.length ? (
            <SongTable key={`${id} ${key}`} label={title} songs={songs} numbered />
          ) : (
            <Note>No songs on this album yet.</Note>
          )}
        </>
      )}
    </Loaded>
  );
}

export function PlaylistPage() {
  const playlist = useQuery(useLibrary().playlist(useParams().id!));
  const menu = usePlaylistMenu();
  const pins = usePins();
  return (
    <Loaded query={playlist} what="this playlist" whole>
      {({ id, name, tracks }) => (
        <>
          <ListHeader
            picture={<Mosaic ids={firstCovers(tracks)} className={PICTURE} />}
            title={name}
            detail={songsAndLength(tracks)}
            songs={tracks}
            beside={
              <>
                <DownloadButton songs={tracks} />
                <IconButton
                  label={pins.has(id) ? "Unpin from sidebar" : "Pin to sidebar"}
                  on={pins.has(id)}
                  onClick={() => pins.toggle(id)}
                >
                  <PinIcon />
                </IconButton>
                <MoreButton items={() => menu({ id, name })} />
              </>
            }
          />
          {!tracks.length ? (
            <Note>No songs in this playlist yet. {MENU_PRESS} a song anywhere to add it.</Note>
          ) : isOwn(id) ? (
            <OwnSongs key={id} id={id} name={name} tracks={tracks} />
          ) : (
            <SongTable key={id} label={name} songs={tracks} />
          )}
        </>
      )}
    </Loaded>
  );
}

// The songs of a playlist somebody made, which can be put in order and taken out.
function OwnSongs({ id, name, tracks }: { id: OwnId; name: string; tracks: ListedTrack[] }) {
  const rows = usePlaylistRows(id);
  const { open } = useOverThePage();
  const askToTakeOut = (chosen: ReadonlySet<number>) =>
    open((leave) => (
      <Dialog
        title={`Remove ${counted(chosen.size, "song")} from “${name}”?`}
        action="Remove"
        onDone={async () => {
          leave();
          rows.takeOut(tracks, chosen);
        }}
        onLeave={leave}
      >
        <p className="text-muted">{chosen.size === 1 ? "It stays" : "They stay"} in your library.</p>
      </Dialog>
    ));
  return (
    <SongTable label={name} songs={tracks} onOrder={(order) => rows.reorder(tracks, order)} onTakeOut={askToTakeOut} />
  );
}

export function ArtistPage() {
  const artist = useQuery(useLibrary().artist(useParams().id!));
  const menu = useArtistMenu();
  return (
    <Loaded query={artist} what="this artist" whole>
      {({ id, name, category, songs, albums }) => (
        <>
          <ListHeader
            picture={<Cover id={albums[0]?.cover_id ?? null} className="size-40 rounded-full" />}
            title={name}
            detail={songsAndLength(songs)}
            songs={songs}
            beside={<MoreButton items={() => menu({ id, name, category })} />}
          />
          {albums.length > 0 && (
            <Shelf title="Albums">
              <AlbumTiles items={albums} rows={1} />
            </Shelf>
          )}
          {songs.length > 0 && (
            <Shelf title="Songs">
              <SongTable key={id} label={`Songs by ${name}`} songs={songs} />
            </Shelf>
          )}
        </>
      )}
    </Loaded>
  );
}
