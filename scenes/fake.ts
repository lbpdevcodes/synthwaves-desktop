import type { Server } from "../src/lib/server";
import type {
  Album,
  Artist,
  Found,
  Home,
  ListedAlbum,
  ListedArtist,
  ListedPlaylist,
  Playlist,
  Show,
  Video,
  VideoEntry,
  Videos,
} from "../src/library";
import type { ListedTrack } from "../src/player/queue";

const song = (id: number, title: string, album: ListedAlbum, duration = 60): ListedTrack => ({
  id,
  title,
  artist: album.artist,
  artist_id: album.artist_id,
  album: album.title,
  album_id: album.id,
  cover_id: album.cover_id,
  duration,
  gain_db: -6,
  has_audio: true,
});

const artists: ListedArtist[] = ["The Midnight Drive", "Neon Harbour", "Vector Coast", "Laser Meridian"].map(
  (name, index) => ({
    id: index + 1,
    name,
    category: "music",
    songs_count: 12,
    plays_count: 40 - index,
    cover_id: index,
  }),
);

const NAMES = ["Test Tones", "Short Tones", "Chrome Skyline", "Overnight Tapes", "Palm Static", "Cassette Sunset"];
const albums: ListedAlbum[] = Array.from({ length: 80 }, (_, index) => {
  const artist = artists[index % artists.length]!;
  const volume = Math.floor(index / NAMES.length);
  return {
    id: index + 1,
    title: `${NAMES[index % NAMES.length]}${volume ? ` ${volume + 1}` : ""}`,
    artist: artist.name,
    artist_id: artist.id,
    year: 1984 + (index % 40),
    songs_count: 2 + (index % 9),
    added_at: new Date(Date.UTC(2026, 0, 1) - index * 86_400_000).toISOString(),
    cover_id: index,
  };
});

const songsOf = (album: ListedAlbum): ListedTrack[] => {
  if (album.id === 1) return [song(1, "First Tone", album), song(2, "Second Tone", album)];
  if (album.id === 2) return ["One", "Two", "Three"].map((name, index) => song(3 + index, `Short ${name}`, album, 6));
  return Array.from({ length: album.songs_count }, (_, index) =>
    song(album.id * 100 + index, `${album.title}, part ${index + 1}`, album, 180 + index * 7),
  );
};
const everySong = albums.flatMap(songsOf);
const pick = (id: string | undefined, from: { id: number }[]) => from.findIndex((one) => one.id === Number(id));

const playlists: ListedPlaylist[] = [
  { id: "favorites", name: "Favorites", tracks_count: 1, cover_ids: [0], last_played_at: null },
  ...["Night driving", "Focus", "Running, but the tape is warped", "Sunday"].map((name, index) => ({
    id: index + 1,
    name,
    tracks_count: 120,
    cover_ids: [0, 1, 2, 3].map((cover) => cover + index),
    last_played_at: `2026-12-0${9 - index}T00:00:00Z`,
  })),
];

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

function answer(path: string): unknown {
  const [name, id] = path.replace("/web/", "").split(/[/?]/);
  switch (id === undefined ? name : `${name}/`) {
    case "home":
      return { recent_songs: songsOf(albums[0]!), top_songs: everySong.slice(5, 11), continuing: [] } satisfies Home;
    case "albums":
      return { albums };
    case "albums/": {
      const album = albums[pick(id, albums)];
      return album && ({ ...album, songs: songsOf(album) } satisfies Album);
    }
    case "artists":
      return { artists };
    case "artists/": {
      const artist = artists[pick(id, artists)];
      const theirs = albums.filter(({ artist_id }) => artist_id === artist?.id);
      return artist && ({ ...artist, albums: theirs, songs: theirs.flatMap(songsOf) } satisfies Artist);
    }
    case "playlists":
      return { playlists };
    case "playlists/": {
      const playlist = playlists.find((one) => String(one.id) === id);
      const tracks = everySong.slice(0, playlist?.tracks_count);
      return playlist && ({ id: playlist.id, name: playlist.name, tracks } satisfies Playlist);
    }
    case "favorites":
      return { track_ids: [2] };
    case "videos":
      return {
        continuing: [],
        folders: [{ id: 1, name: "Signal Lost", kind: "show", videos_count: 3, cover_id: 5 }],
        movies: [film],
      } satisfies Videos;
    case "videos/": {
      const at = pick(id, signal);
      return {
        ...(signal[at] ?? film),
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
    case "search/": {
      const words = new URLSearchParams(path.split("?")[1]).get("q")!.toLowerCase();
      const has = (text: string) => text.toLowerCase().includes(words);
      return {
        artists: artists.filter((one) => has(one.name)),
        albums: albums.filter((one) => has(one.title)).slice(0, 12),
        playlists: playlists.filter((one) => has(one.name)),
        songs: everySong.filter((one) => has(one.title)).slice(0, 30),
        folders: [],
        videos: [film].filter((one) => has(one.title)),
      } satisfies Found;
    }
    default:
      return undefined;
  }
}

interface Entry {
  playlist_track_id: number;
  track: ListedTrack;
}
type Said = {
  playlist?: { name: string };
  track_ids?: number[];
  playlist_track_ids?: number[];
  source_playlist_id?: number;
};

// Playlists that can be edited, as the server keeps them: a song in one has its own number there.
class Playlists {
  #next = 9000;
  #kept = playlists.flatMap(({ id, name, tracks_count }) =>
    id === "favorites"
      ? []
      : {
          id,
          name,
          entries: everySong
            .slice(0, tracks_count)
            .map((track, index): Entry => ({ playlist_track_id: id * 1000 + index + 1, track: { ...track } })),
        },
  );

  read(path: string): unknown {
    const url = new URL(path, "http://fake");
    const [, door, , id] = url.pathname.split("/");
    if (path === "/web/playlists") return { playlists: [playlists[0], ...this.#kept.map((one) => this.#listed(one))] };
    const at = Number(door === "api" ? url.pathname.split("/")[4] : id);
    const playlist = url.pathname.includes("/playlists/") ? this.#kept.find((one) => one.id === at) : undefined;
    if (!playlist) return undefined;
    if (door === "web") return { ...playlist, entries: undefined, tracks: playlist.entries.map(({ track }) => track) };
    const page = Number(url.searchParams.get("page") ?? 1);
    return {
      tracks: playlist.entries.slice((page - 1) * 100, page * 100),
      pagination: { total_pages: Math.max(1, Math.ceil(playlist.entries.length / 100)) },
    };
  }

  change(method: string, path: string, body: unknown): unknown {
    const [, , , what, at, part, entry] = path.split("/");
    if (what !== "playlists") return null;
    const said = (body ?? {}) as Said;
    if (at === undefined) {
      const made = { id: this.#next++, name: said.playlist!.name, entries: this.#entries(said.track_ids!) };
      this.#kept.push(made);
      return { id: made.id, name: made.name };
    }
    const playlist = this.#kept.find((one) => one.id === Number(at));
    if (!playlist) throw { kind: "not_found" };
    if (part === "track_order") {
      const order = said.playlist_track_ids!;
      if (new Set(order).size !== playlist.entries.length) throw { kind: "invalid", why: "must list every entry" };
      playlist.entries = order.map((id) => playlist.entries.find((one) => one.playlist_track_id === id)!);
    } else if (part === "merge") {
      const from = this.#kept.find((one) => one.id === said.source_playlist_id)!;
      this.#kept = this.#kept.filter((one) => one !== from);
    } else if (part === "tracks" && method === "POST") {
      const held = new Set(playlist.entries.map(({ track }) => track.id));
      const added = this.#entries(said.track_ids!.filter((id) => !held.has(id)));
      playlist.entries.push(...added);
      return { added: added.length, tracks_count: playlist.entries.length };
    } else if (part === "tracks") {
      playlist.entries = playlist.entries.filter((one) => one.playlist_track_id !== Number(entry));
    } else if (method === "DELETE") {
      this.#kept = this.#kept.filter((one) => one !== playlist);
    } else playlist.name = said.playlist!.name;
    return null;
  }

  #entries = (ids: number[]) =>
    ids.map((id): Entry => ({ playlist_track_id: this.#next++, track: everySong.find((one) => one.id === id)! }));

  #listed = ({ id, name, entries }: { id: number; name: string; entries: Entry[] }) => ({
    ...(playlists.find((one) => one.id === id) ?? { cover_ids: [], last_played_at: null }),
    id,
    name,
    tracks_count: entries.length,
  });
}

// A pretend server, with whatever a scene or test wants to be different.
export function fakeServer(different: Partial<Server> = {}): Server {
  let signedIn = true;
  let full = false;
  const kept = new Playlists();
  return {
    signedIn: async () => signedIn,
    signIn: async () => void (signedIn = true),
    signOut: async () => void (signedIn = false),
    read: async <T>(path: string) => {
      const found = kept.read(path) ?? answer(path);
      if (found === undefined) throw { kind: "not_found" };
      return found as T;
    },
    change: async (method, path, body) => kept.change(method, path, body),
    stream: async (kind, id) =>
      kind === "song" ? `/scenes/media/song-${id <= 5 ? id : 1 + (id % 2)}.mp3` : "/scenes/media/video-7.mp4",
    subtitles: async () => "WEBVTT\n\n00:00.000 --> 00:20.000\nThe subtitles are here",
    cover: (id) => `/scenes/media/cover-${id % 6}.svg`,
    update: async () => null,
    restartToUpdate: async () => undefined,
    onMenu: () => () => undefined,
    isFullScreen: async () => full,
    setFullScreen: async (on) => void (full = on),
    ...different,
  };
}
