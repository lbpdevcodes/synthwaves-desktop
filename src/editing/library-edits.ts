import { useQueryClient } from "@tanstack/react-query";
import { useDownloads } from "../downloads";
import { useServer } from "../lib/context";
import { isNotFound } from "../lib/trouble";
import { useLibrary, WITHOUT_MUSIC, type Artist } from "../library";
import { usePlayer } from "../player/player";
import { asQueued, type ListedTrack, type Revision } from "../player/queue";
import type { Changes } from "./drafts";

export interface SongDetail {
  id: number;
  title: string;
  artist: { id: number; name: string };
  album: { id: number; title: string };
  track_number: number | null;
  disc_number: number | null;
  release_year: number | null;
  language: string | null;
  content_rating: string | null;
  lyrics: string | null;
  duration: number | null;
  bitrate: number | null;
  file_format: string | null;
  file_size: number | null;
  tags: Tag[];
}
export interface Tag {
  tagging_id: number;
  name: string;
  tag_type: string;
}
export interface AlbumDetail {
  id: number;
  title: string;
  artist: { id: number; name: string };
  year: number | null;
  genre: string | null;
}

// An artist's own albums. They are listed with the ones they only sing on.
export const ownAlbums = ({ id, albums }: Artist) => albums.filter((album) => album.artist_id === id);

export function useLibraryEdits() {
  const server = useServer();
  const client = useQueryClient();
  const library = useLibrary();
  const player = usePlayer();
  const downloads = useDownloads();
  // The queue has its own copy of each song, and so has this computer of a downloaded one.
  const revise = (revision: Revision) => {
    player.revise(revision);
    downloads.revise(revision);
  };

  const readAgain = () =>
    void client.invalidateQueries({ predicate: ({ queryKey }) => !WITHOUT_MUSIC.includes(queryKey[0]) });
  // Songs that can't be read keep their old names.
  const relabel = (songs: Promise<ListedTrack[]>) =>
    songs.then(
      (fresh) => {
        const now = new Map(fresh.map((song) => [song.id, song]));
        revise((queued) => (now.has(queued.id) ? asQueued(now.get(queued.id)!) : queued));
      },
      () => undefined,
    );
  const songsOn = (id: number) => client.fetchQuery(library.album(id)).then(({ songs }) => songs);
  const songsBy = (id: number) => client.fetchQuery(library.artist(id)).then(({ songs }) => songs);
  const albumChanged = (id: number) => {
    readAgain();
    void relabel(songsOn(id));
  };
  const artistChanged = (id: number) => {
    readAgain();
    void relabel(songsBy(id));
  };
  const change = async <T>(...asked: Parameters<typeof server.change>) => (await server.change(...asked)) as T;

  return {
    song: (id: number) => server.read<SongDetail>(`/api/v1/tracks/${id}`),
    album: (id: number) => server.read<AlbumDetail>(`/api/v1/albums/${id}`),
    // As they are now, for a question that counts what goes.
    albumWhole: (id: number) => client.fetchQuery({ ...library.album(id), staleTime: 0 }),
    artistWhole: (id: number) => client.fetchQuery({ ...library.artist(id), staleTime: 0 }),

    // A form saves in several steps, and says when it is through, or when it stopped halfway.
    saveSong: (id: number, track: Changes) => change<SongDetail>("PUT", `/api/v1/tracks/${id}`, { track }),
    tag: (id: number, name: string) =>
      change("POST", "/api/v1/taggings", { name, tag_type: "genre", taggable_type: "Track", taggable_id: id }),
    untag: ({ tagging_id }: Tag) => change("DELETE", `/api/v1/taggings/${tagging_id}`),
    saveAlbum: (id: number, album: Changes) => change<AlbumDetail>("PUT", `/api/v1/albums/${id}`, { album }),
    setCover: (id: number, picture: Blob) => server.setCover(id, picture),
    removeCover: (id: number) => change("DELETE", `/api/v1/albums/${id}/cover`),
    albumChanged,

    saveArtist: async (id: number, artist: Changes) => {
      await change("PUT", `/api/v1/artists/${id}`, { artist });
      artistChanged(id);
    },
    // One at a time, saying which are gone. One that was gone already counts.
    deleteSongs: async (ids: number[], onGone: (id: number) => void) => {
      const gone = new Set<number>();
      try {
        for (const id of ids) {
          await server.change("DELETE", `/api/v1/tracks/${id}`).catch((error: unknown) => {
            if (!isNotFound(error)) throw error;
          });
          gone.add(id);
          onGone(id);
        }
      } finally {
        revise((queued) => (gone.has(queued.id) ? null : queued));
        readAgain();
      }
    },
    deleteAlbum: async (id: number) => {
      await change("DELETE", `/api/v1/albums/${id}`);
      revise((queued) => (queued.album_id === id ? null : queued));
      readAgain();
    },
    deleteArtist: async (artist: Artist) => {
      await change("DELETE", `/api/v1/artists/${artist.id}`);
      const albums = new Set(ownAlbums(artist).map(({ id }) => id));
      revise((queued) => (queued.artist_id === artist.id || albums.has(queued.album_id) ? null : queued));
      readAgain();
    },
    mergeAlbum: async (from: number, into: number) => {
      await change("POST", `/api/v1/albums/${into}/merge`, { source_album_id: from });
      albumChanged(into);
    },
    mergeArtist: async (from: number, into: number) => {
      await change("POST", `/api/v1/artists/${into}/merge`, { source_artist_id: from });
      artistChanged(into);
    },
  };
}
