import { useQuery } from "@tanstack/react-query";
import { useEffect, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { TextButton } from "../components/buttons";
import { PlusIcon, UploadIcon } from "../components/icons";
import { ListTitle } from "../components/list-title";
import { Loaded, Note, PageTitle, Shelf } from "../components/page";
import { SongTable } from "../components/song-table";
import { AlbumTiles, ArtistTiles, PlaylistTiles, VideoTiles } from "../components/tiles";
import { useDownloads } from "../downloads";
import { useNewPlaylist } from "../editing/playlist-dialogs";
import { pageNumber } from "../frame/places";
import { useServer } from "../lib/context";
import { isOffline } from "../lib/trouble";
import { useLibrary } from "../library";
import { useView } from "../lists/view";
import { mostPlayedFirst, newestFirst, recentlyPlayedFirst } from "../orders";

// With no connection the app opens at what is on this computer. Later on, Home is Home.
function useOfflineStart(error: unknown) {
  const some = useDownloads().kept.length > 0;
  const navigate = useNavigate();
  const lost = isOffline(error) && some;
  useEffect(() => {
    if (lost && pageNumber() === 0) void navigate("/downloads", { replace: true });
  }, [lost, navigate]);
}

// For somebody whose library is still empty.
function NoMusic({ children }: { children: ReactNode }) {
  const { uploads } = useServer();
  return (
    <>
      <Note>{children}</Note>
      <TextButton onClick={() => void uploads.choose("files")}>
        <UploadIcon className="size-4" /> Upload music…
      </TextButton>
    </>
  );
}

// Nothing played yet, which may be because there is nothing to play.
function NoPlays() {
  const albums = useQuery(useLibrary().albums);
  const words = "Songs you play show up here.";
  return albums.data?.length === 0 ? <NoMusic>{words}</NoMusic> : <Note>{words}</Note>;
}

export function HomePage() {
  const library = useLibrary();
  const home = useQuery(library.home);
  useOfflineStart(home.error);
  const playlists = useQuery(library.playlists);
  const recent = recentlyPlayedFirst(playlists.data ?? []);
  return (
    <>
      <PageTitle>Home</PageTitle>
      {recent.length > 0 && (
        <Shelf title="Playlists">
          <PlaylistTiles items={recent} rows={1} />
        </Shelf>
      )}
      <Loaded query={home} what="what you played">
        {({ recent_songs, top_songs, continuing }) =>
          recent_songs.length + continuing.length === 0 ? (
            <NoPlays />
          ) : (
            <>
              {recent_songs.length > 0 && (
                <Shelf title="Played recently">
                  <SongTable label="Played recently" songs={recent_songs} main={false} />
                </Shelf>
              )}
              {continuing.length > 0 && (
                <Shelf title="Continue watching">
                  <VideoTiles items={continuing} rows={1} />
                </Shelf>
              )}
              {top_songs.length > 0 && (
                <Shelf title="Most played lately">
                  <SongTable label="Most played lately" songs={top_songs} main={false} />
                </Shelf>
              )}
            </>
          )
        }
      </Loaded>
    </>
  );
}

export function PlaylistsPage() {
  const playlists = useQuery(useLibrary().playlists);
  const newPlaylist = useNewPlaylist();
  const [view, setView] = useView();
  return (
    <>
      <ListTitle
        title="Playlists"
        view={view}
        onView={setView}
        beside={
          <TextButton onClick={newPlaylist}>
            <PlusIcon className="size-4" /> New playlist
          </TextButton>
        }
      />
      <Loaded query={playlists} what="your playlists">
        {(all) =>
          all.length ? (
            <PlaylistTiles items={recentlyPlayedFirst(all)} main view={view} />
          ) : (
            <Note>No playlists yet.</Note>
          )
        }
      </Loaded>
    </>
  );
}

export function ArtistsPage() {
  const artists = useQuery(useLibrary().artists);
  const [view, setView] = useView();
  return (
    <>
      <ListTitle title="Artists" view={view} onView={setView} />
      <Loaded query={artists} what="your artists">
        {(all) =>
          all.length ? (
            <ArtistTiles items={mostPlayedFirst(all)} main view={view} />
          ) : (
            <NoMusic>No artists yet. They come with the music you upload.</NoMusic>
          )
        }
      </Loaded>
    </>
  );
}

export function AlbumsPage() {
  const albums = useQuery(useLibrary().albums);
  const [view, setView] = useView();
  return (
    <>
      <ListTitle title="Albums" view={view} onView={setView} />
      <Loaded query={albums} what="your albums">
        {(all) =>
          all.length ? (
            <AlbumTiles items={newestFirst(all)} main view={view} />
          ) : (
            <NoMusic>No albums yet. They come with the music you upload.</NoMusic>
          )
        }
      </Loaded>
    </>
  );
}
