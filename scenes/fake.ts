import type { Server } from "../src/lib/server";
import type { Found, Home, Movie, Show, Video, VideoEntry, Videos } from "../src/library";
import { pretendDownloads } from "./downloads";
import { PretendLibrary } from "./library";
import { pretendUploads } from "./uploads";

const film: VideoEntry = {
  id: 7,
  title: "A Test Pattern",
  year: 2026,
  duration: 60,
  season: null,
  episode: null,
  folder_name: null,
  position: 0,
  finished: false,
  watched_at: null,
  cover_id: 4,
};
const signal: VideoEntry[] = [
  { ...film, id: 8, title: "Pilot", season: 1, episode: 1, position: 20, watched_at: "2026-12-20T00:00:00Z" },
  { ...film, id: 9, title: "Static", season: 1, episode: 2 },
  { ...film, id: 10, title: "Return", season: 2, episode: 1 },
].map((episode) => ({ ...episode, folder_name: "Signal Lost" }));

const GENRES = ["action", "comedy", "drama", "science fiction", "thriller"];
const [REELS, NIGHTS] = [
  ["Chrome", "Midnight", "Neon", "Paper", "Static", "Velvet"],
  ["Harbour", "Highway", "Signal"],
];
// Enough for three pages.
const movies: Movie[] = [
  { ...film, genres: ["drama"], added_at: "2026-12-01 00:00:00" },
  ...Array.from({ length: 110 }, (_, index) => ({
    ...film,
    id: 100 + index,
    title: `${REELS[index % 6]} ${NIGHTS[index % 3]}${index < 6 ? "" : ` ${Math.floor(index / 6) + 1}`}`,
    year: index % 9 ? 1980 + (index % 40) : null,
    duration: 5400 + index * 30,
    finished: index % 4 === 0,
    cover_id: index % 6,
    genres: [GENRES[index % 5]!],
    added_at: new Date(Date.UTC(2026, 10, 30) - index * 86_400_000).toISOString(),
  })),
];

function answer(library: PretendLibrary, path: string): unknown {
  const url = new URL(path, "http://fake");
  const [, door, ...rest] = url.pathname.split("/");
  if (door === "api") return library.detail(rest[1]!, Number(rest[2]), Number(url.searchParams.get("page") ?? 1));
  const [name, id] = rest;
  switch (id === undefined ? name : `${name}/`) {
    case "home": {
      const { songs } = library;
      return { recent_songs: songs.slice(0, 2), top_songs: songs.slice(5, 11), continuing: [] } satisfies Home;
    }
    case "albums":
      return { albums: library.albums };
    case "albums/":
      return library.album(Number(id));
    case "artists":
      return { artists: library.artists };
    case "artists/":
      return library.artist(Number(id));
    case "playlists":
      return { playlists: library.playlists };
    case "playlists/":
      return library.playlist(id!);
    case "favorites":
      return { track_ids: [2] };
    case "videos":
      return {
        continuing: [],
        folders: [
          {
            id: 1,
            name: "Signal Lost",
            kind: "show",
            videos_count: 3,
            cover_id: 5,
            genres: ["drama"],
            finished_count: 0,
          },
        ],
        movies,
      } satisfies Videos;
    case "videos/": {
      const at = signal.findIndex((one) => one.id === Number(id));
      return {
        ...(signal[at] ?? movies.find((one) => one.id === Number(id)) ?? film),
        folder: at < 0 ? null : { id: 1, name: "Signal Lost" },
        subtitles: [
          { id: 1, label: "English", language: "en" },
          { id: 2, label: "French", language: "fr" },
        ],
        next: at < 0 ? null : (signal[at + 1] ?? null),
      } satisfies Video;
    }
    case "shows/":
      return { id: 1, name: "Signal Lost", videos: signal } satisfies Show;
    case "search": {
      const words = url.searchParams.get("q")!.toLowerCase();
      const has = (text: string) => text.toLowerCase().includes(words);
      return {
        artists: library.artists.filter((one) => has(one.name)),
        albums: library.albums.filter((one) => has(one.title)).slice(0, 12),
        playlists: library.playlists.filter((one) => has(one.name)),
        songs: library.songs.filter((one) => has(one.title)).slice(0, 30),
        folders: [],
        videos: [film].filter((one) => has(one.title)),
      } satisfies Found;
    }
    default:
      return undefined;
  }
}

// A pretend server, with whatever a scene or test wants to be different.
export function fakeServer(different: Partial<Server> = {}): Server {
  let signedIn: string | null = "https://music.example.com";
  let full = false;
  const library = new PretendLibrary();
  return {
    signedIn: async () => signedIn,
    signIn: async (server) => (signedIn = server.includes("://") ? server : `https://${server}`),
    signOut: async () => void (signedIn = null),
    read: async <T>(path: string) => {
      const found = answer(library, path);
      if (found === undefined) throw { kind: "not_found" };
      return structuredClone(found) as T;
    },
    change: async (method, path, body) => library.change(method, path, body),
    setCover: async (album) => library.setCover(album),
    stream: async (kind, id) =>
      kind === "song" ? `/scenes/media/song-${id <= 5 ? id : 1 + (id % 2)}.mp3` : "/scenes/media/video-7.mp4",
    subtitles: async () => "WEBVTT\n\n00:00.000 --> 00:20.000\nThe subtitles are here",
    cover: (id) => `/scenes/media/cover-${id % 6}.svg`,
    update: async () => null,
    restartToUpdate: async () => undefined,
    onMenu: () => () => undefined,
    uploads: pretendUploads(),
    downloads: pretendDownloads(),
    isFullScreen: async () => full,
    setFullScreen: async (on) => void (full = on),
    ...different,
  };
}
