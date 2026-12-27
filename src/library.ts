import { queryOptions, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { useServer } from "./lib/context";
import type { Server } from "./lib/server";
import { usePlayer } from "./player/player";
import { shuffle, startOf, type ListedTrack } from "./player/queue";

// What `/web/*` answers, as the web app names it.
export interface ListedPlaylist {
  id: number | "favorites";
  name: string;
  tracks_count: number;
  cover_ids: number[];
  last_played_at: string | null;
}

export interface Playlist {
  id: number | "favorites";
  name: string;
  tracks: ListedTrack[];
}

export interface ListedArtist {
  id: number;
  name: string;
  category: "music" | "podcast";
  songs_count: number;
  plays_count: number;
  cover_id: number | null;
}

export interface ListedAlbum {
  id: number;
  title: string;
  artist: string;
  artist_id: number;
  year: number | null;
  songs_count: number;
  added_at: string;
  cover_id: number | null;
}

export interface Artist extends Pick<ListedArtist, "id" | "name" | "category"> {
  songs: ListedTrack[];
  albums: ListedAlbum[];
}

export interface Album extends Omit<ListedAlbum, "songs_count" | "added_at"> {
  songs: ListedTrack[];
}

export interface VideoEntry {
  id: number;
  title: string;
  year: number | null;
  duration: number | null;
  season: number | null;
  episode: number | null;
  folder_name: string | null;
  position: number;
  finished: boolean;
  watched_at: string | null;
  cover_id: number | null;
}

export interface Folder {
  id: number;
  name: string;
  kind: "show" | "collection";
  videos_count: number;
  cover_id: number | null;
  // Not said by a server from before SYN-214, and not in a search.
  genres?: string[];
  finished_count?: number;
}

// A video as the videos page lists it. An older server says neither of these.
export interface Movie extends VideoEntry {
  genres?: string[];
  added_at?: string | null;
}

export interface Videos {
  continuing: VideoEntry[];
  folders: Folder[];
  movies: Movie[];
}

export interface Show {
  id: number;
  name: string;
  videos: VideoEntry[];
}

export interface Subtitle {
  id: number;
  label: string;
  language: string | null;
}

export interface Video extends VideoEntry {
  folder: { id: number; name: string } | null;
  subtitles: Subtitle[];
  next: VideoEntry | null;
}

export interface Home {
  recent_songs: ListedTrack[];
  top_songs: ListedTrack[];
  continuing: VideoEntry[];
}

export interface Found {
  artists: ListedArtist[];
  albums: ListedAlbum[];
  playlists: ListedPlaylist[];
  songs: ListedTrack[];
  folders: Folder[];
  videos: VideoEntry[];
}

// Every question the screens ask, and what its answer is kept under.
const questions = (server: Server) => ({
  // Read again on each visit home, since playing changes it.
  home: queryOptions({ queryKey: ["home"], queryFn: () => server.read<Home>("/web/home"), staleTime: 0 }),
  playlists: queryOptions({
    queryKey: ["playlists"],
    queryFn: async () => (await server.read<{ playlists: ListedPlaylist[] }>("/web/playlists")).playlists,
  }),
  playlist: (id: number | string) =>
    queryOptions({
      queryKey: ["playlist", String(id)],
      queryFn: () => server.read<Playlist>(`/web/playlists/${encodeURIComponent(id)}`),
    }),
  artists: queryOptions({
    queryKey: ["artists"],
    queryFn: async () => (await server.read<{ artists: ListedArtist[] }>("/web/artists")).artists,
  }),
  artist: (id: number | string) =>
    queryOptions({
      queryKey: ["artist", String(id)],
      queryFn: () => server.read<Artist>(`/web/artists/${encodeURIComponent(id)}`),
    }),
  albums: queryOptions({
    queryKey: ["albums"],
    queryFn: async () => (await server.read<{ albums: ListedAlbum[] }>("/web/albums")).albums,
  }),
  album: (id: number | string) =>
    queryOptions({
      queryKey: ["album", String(id)],
      queryFn: () => server.read<Album>(`/web/albums/${encodeURIComponent(id)}`),
    }),
  videos: queryOptions({ queryKey: ["videos"], queryFn: () => server.read<Videos>("/web/videos") }),
  show: (id: number | string) =>
    queryOptions({
      queryKey: ["show", String(id)],
      queryFn: () => server.read<Show>(`/web/shows/${encodeURIComponent(id)}`),
    }),
  search: (words: string) =>
    queryOptions({
      queryKey: ["search", words],
      queryFn: () => server.read<Found>(`/web/search?q=${encodeURIComponent(words)}`),
    }),
  favorites: queryOptions({
    queryKey: ["favorites"],
    queryFn: async () => (await server.read<{ track_ids: number[] }>("/web/favorites")).track_ids,
  }),
});

export function useLibrary() {
  const server = useServer();
  return useMemo(() => questions(server), [server]);
}

// Playing a list of songs from its first playable one, or mixed.
export function usePlaySongs() {
  const player = usePlayer();
  const start = (queue: ReturnType<typeof shuffle>) => queue && player.play(queue);
  return {
    inOrder: (songs: ListedTrack[]) => start(startOf(songs)),
    mixed: (songs: ListedTrack[]) => start(shuffle(songs)),
  };
}

// Playing something from its cover, reading its songs first.
export function usePlayFromTile() {
  const client = useQueryClient();
  const library = useLibrary();
  const play = usePlaySongs();
  const start = (songs: Promise<ListedTrack[]>) => void songs.then(play.inOrder, () => undefined);
  return {
    playlist: (id: ListedPlaylist["id"]) => start(client.fetchQuery(library.playlist(id)).then(({ tracks }) => tracks)),
    artist: (id: number) => start(client.fetchQuery(library.artist(id)).then(({ songs }) => songs)),
    album: (id: number) => start(client.fetchQuery(library.album(id)).then(({ songs }) => songs)),
  };
}

// What the other queries' first key is not: every list that shows music may hold what was edited or added.
export const WITHOUT_MUSIC: unknown[] = ["videos", "show", "video"];
