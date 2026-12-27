import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router";
import { Loaded, Note, PageTitle, Shelf } from "../components/page";
import { SongTable } from "../components/song-table";
import { AlbumTiles, ArtistTiles, PlaylistTiles, VideoTiles } from "../components/tiles";
import { useLibrary } from "../library";

export function SearchPage() {
  const words = useSearchParams()[0].get("q") ?? "";
  // The last answer stays up while the next one comes, so the page doesn't blink at each letter.
  const found = useQuery({ ...useLibrary().search(words), placeholderData: keepPreviousData });
  return (
    <>
      <PageTitle>Results for “{words}”</PageTitle>
      <Loaded query={found} what="the results">
        {({ artists, albums, playlists, songs, videos }) =>
          artists.length + albums.length + playlists.length + songs.length + videos.length === 0 ? (
            <Note>Nothing matches “{words}”. Try fewer letters, or another spelling.</Note>
          ) : (
            <>
              {songs.length > 0 && (
                <Shelf title="Songs">
                  <SongTable label="Songs found" songs={songs.slice(0, 8)} main={false} />
                </Shelf>
              )}
              {artists.length > 0 && (
                <Shelf title="Artists">
                  <ArtistTiles items={artists} rows={1} />
                </Shelf>
              )}
              {albums.length > 0 && (
                <Shelf title="Albums">
                  <AlbumTiles items={albums} rows={2} />
                </Shelf>
              )}
              {playlists.length > 0 && (
                <Shelf title="Playlists">
                  <PlaylistTiles items={playlists} rows={1} />
                </Shelf>
              )}
              {videos.length > 0 && (
                <Shelf title="Videos">
                  <VideoTiles items={videos} rows={2} />
                </Shelf>
              )}
            </>
          )
        }
      </Loaded>
    </>
  );
}
