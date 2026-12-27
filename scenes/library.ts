import type { Album, Artist, ListedAlbum, ListedArtist, ListedPlaylist, Playlist } from "../src/library";
import type { ListedTrack } from "../src/player/queue";

interface KeptArtist {
  id: number;
  name: string;
  category: "music" | "podcast";
  plays_count: number;
}
type KeptAlbum = Omit<ListedAlbum, "artist" | "songs_count"> & { genre: string | null };
interface KeptSong {
  id: number;
  title: string;
  album_id: number;
  artist_id: number;
  duration: number;
  track_number: number | null;
  disc_number: number | null;
  release_year: number | null;
  language: string | null;
  content_rating: string | null;
  lyrics: string | null;
  tags: { tagging_id: number; name: string; tag_type: string }[];
}
interface KeptPlaylist {
  id: number;
  name: string;
  last_played_at: string | null;
  entries: { playlist_track_id: number; song: number }[];
}

const NAMES = ["Test Tones", "Short Tones", "Chrome Skyline", "Overnight Tapes", "Palm Static", "Cassette Sunset"];

const firstArtists = (): KeptArtist[] =>
  ["The Midnight Drive", "Neon Harbour", "Vector Coast", "Laser Meridian"].map((name, index) => ({
    id: index + 1,
    name,
    category: "music",
    plays_count: 40 - index,
  }));

const firstAlbums = (): KeptAlbum[] =>
  Array.from({ length: 80 }, (_, index) => {
    const volume = Math.floor(index / NAMES.length);
    return {
      id: index + 1,
      title: `${NAMES[index % NAMES.length]}${volume ? ` ${volume + 1}` : ""}`,
      artist_id: (index % 4) + 1,
      year: 1984 + (index % 40),
      genre: null,
      added_at: new Date(Date.UTC(2026, 0, 1) - index * 86_400_000).toISOString(),
      cover_id: index,
    };
  });

function firstSongs({ id: album_id, artist_id, title }: KeptAlbum, index: number): KeptSong[] {
  const song = (id: number, title: string, duration: number, place: number): KeptSong => ({
    id,
    title,
    album_id,
    artist_id,
    duration,
    track_number: place + 1,
    disc_number: 1,
    release_year: null,
    language: null,
    content_rating: null,
    lyrics: null,
    tags: [],
  });
  if (album_id === 1) return ["First Tone", "Second Tone"].map((name, place) => song(1 + place, name, 60, place));
  if (album_id === 2) return ["One", "Two", "Three"].map((name, place) => song(3 + place, `Short ${name}`, 6, place));
  return Array.from({ length: 2 + (index % 9) }, (_, place) =>
    song(album_id * 100 + place, `${title}, part ${place + 1}`, 180 + place * 7, place),
  );
}

type Values = Record<string, string | number | null>;
interface Said {
  track?: Values;
  album?: Values;
  artist?: Values;
  playlist?: { name: string };
  track_ids?: number[];
  playlist_track_ids?: number[];
  source_playlist_id?: number;
  source_album_id?: number;
  source_artist_id?: number;
  taggable_id?: number;
  name?: string;
}

const invalid = (why: string) => ({ kind: "invalid", why });
const without = (values: Values, ...names: string[]): Values =>
  Object.fromEntries(Object.entries(values).filter(([name]) => !names.includes(name)));
const text = (value: string | number | null | undefined) => String(value ?? "").trim();

// A library that can be edited, by the server's rules. Each pretend server has its own.
export class PretendLibrary {
  #next = 9000;
  #artists = firstArtists();
  #albums = firstAlbums();
  #songs = this.#albums.flatMap(firstSongs);
  #playlists: KeptPlaylist[] = ["Night driving", "Focus", "Running, but the tape is warped", "Sunday"].map(
    (name, index) => ({
      id: index + 1,
      name,
      last_played_at: `2026-12-0${9 - index}T00:00:00Z`,
      entries: this.#songs
        .slice(0, 120)
        .map(({ id }, place) => ({ playlist_track_id: (index + 1) * 1000 + place + 1, song: id })),
    }),
  );

  get songs(): ListedTrack[] {
    return this.#songs.map(this.#song);
  }

  get albums(): ListedAlbum[] {
    return this.#albums.map(this.#album).filter(({ songs_count }) => songs_count > 0);
  }

  get artists(): ListedArtist[] {
    return this.#artists.map(({ id, name, category, plays_count }) => ({
      id,
      name,
      category,
      plays_count,
      songs_count: this.#songs.filter((song) => song.artist_id === id).length,
      cover_id: this.#albums.find((album) => album.artist_id === id)?.cover_id ?? null,
    }));
  }

  get playlists(): ListedPlaylist[] {
    const favorites = { id: "favorites", name: "Favorites", tracks_count: 1, cover_ids: [0], last_played_at: null };
    return [
      favorites as ListedPlaylist,
      ...this.#playlists.map(({ id, name, last_played_at, entries }) => ({
        id,
        name,
        last_played_at,
        tracks_count: entries.length,
        cover_ids: entries.length > 3 ? [0, 1, 2, 3].map((cover) => cover + id - 1) : [],
      })),
    ];
  }

  album(id: number): Album | undefined {
    const album = this.#albums.find((one) => one.id === id);
    return album && { ...this.#album(album), songs: this.#on(id).map(this.#song) };
  }

  artist(id: number): Artist | undefined {
    const artist = this.#artists.find((one) => one.id === id);
    if (!artist) return undefined;
    const songs = this.songs.filter((song) => song.artist_id === id);
    const albums = this.albums.filter((one) => one.artist_id === id || songs.some((song) => song.album_id === one.id));
    return { id, name: artist.name, category: artist.category, albums, songs };
  }

  playlist(id: string): Playlist | undefined {
    if (id === "favorites") return { id, name: "Favorites", tracks: this.songs.slice(0, 1) };
    const playlist = this.#playlists.find((one) => one.id === Number(id));
    if (!playlist) return undefined;
    return { id: playlist.id, name: playlist.name, tracks: playlist.entries.map(({ song }) => this.#listed(song)) };
  }

  // What an editor reads.
  detail(what: string, id: number, page: number): unknown {
    if (what === "playlists") {
      const entries = this.#playlists.find((one) => one.id === id)?.entries;
      return (
        entries && {
          tracks: entries.slice((page - 1) * 100, page * 100).map(({ playlist_track_id, song }) => ({
            playlist_track_id,
            track: { id: song },
          })),
          pagination: { total_pages: Math.max(1, Math.ceil(entries.length / 100)) },
        }
      );
    }
    if (what === "tracks") {
      const song = this.#songs.find((one) => one.id === id);
      return song && this.#songDetail(song);
    }
    if (what === "albums") {
      const album = this.#albums.find((one) => one.id === id);
      return album && this.#albumDetail(album);
    }
    return this.#artists.find((one) => one.id === id);
  }

  change(method: string, path: string, body: unknown): unknown {
    const [, , , what, at, part, entry] = path.split("/");
    const said = (body ?? {}) as Said;
    const id = Number(at);
    if (what === "playlists") return this.#changePlaylist(method, at, part, Number(entry), said);
    if (what === "tracks") return method === "DELETE" ? this.#dropSongs([id]) : this.#changeSong(id, said.track!);
    if (what === "taggings") return method === "DELETE" ? this.#untag(id) : this.#tag(said);
    if (what === "albums") return this.#changeAlbum(method, id, part, said);
    if (what === "artists") return this.#changeArtist(method, id, part, said);
    return null;
  }

  setCover(id: number): unknown {
    const album = this.#find(this.#albums, id);
    album.cover_id = this.#next++;
    return this.#albumDetail(album);
  }

  #changeSong(id: number, values: Values) {
    const song = this.#find(this.#songs, id);
    if ("title" in values && !text(values.title)) throw invalid("Title can't be blank");
    if (text(values.artist_name) || text(values.album_title)) {
      const title = text(values.album_title) || this.#find(this.#albums, song.album_id).title;
      if (text(values.artist_name)) song.artist_id = this.#artistNamed(text(values.artist_name));
      song.album_id = this.#albumNamed(title, song.artist_id);
    }
    Object.assign(song, without(values, "artist_name", "album_title"));
    return this.#songDetail(song);
  }

  #changeAlbum(method: string, id: number, part: string | undefined, said: Said) {
    const album = this.#find(this.#albums, id);
    if (part === "merge") {
      this.#mergeAlbum(this.#find(this.#albums, said.source_album_id!), album);
    } else if (part === "cover") {
      album.cover_id = null;
    } else if (method === "DELETE") {
      this.#dropAlbums([id]);
      return null;
    } else {
      const artist_name = said.album!.artist_name;
      if (text(artist_name)) {
        album.artist_id = this.#artistNamed(text(artist_name));
        for (const song of this.#on(id)) song.artist_id = album.artist_id;
      }
      Object.assign(album, without(said.album!, "artist_name"));
    }
    return this.#albumDetail(album);
  }

  #changeArtist(method: string, id: number, part: string | undefined, said: Said) {
    const artist = this.#find(this.#artists, id);
    const own = (of: number) => this.#albums.filter((album) => album.artist_id === of);
    if (part === "merge") {
      const from = said.source_artist_id!;
      for (const album of own(from)) {
        const twin = own(id).find(({ title }) => title === album.title);
        if (twin) this.#mergeAlbum(album, twin);
        album.artist_id = id;
        for (const song of this.#on(album.id)) song.artist_id = id;
      }
      for (const song of this.#songs) if (song.artist_id === from) song.artist_id = id;
      this.#artists = this.#artists.filter((one) => one.id !== from);
    } else if (method === "DELETE") {
      this.#dropAlbums(own(id).map((album) => album.id));
      this.#dropSongs(this.#songs.filter((song) => song.artist_id === id).map((song) => song.id));
      this.#artists = this.#artists.filter((one) => one !== artist);
      return null;
    } else {
      const { name } = said.artist!;
      if (this.#artists.some((one) => one !== artist && one.name === name))
        throw invalid("Name has already been taken");
      Object.assign(artist, said.artist);
    }
    return artist;
  }

  #mergeAlbum(from: KeptAlbum, into: KeptAlbum) {
    for (const song of this.#on(from.id)) Object.assign(song, { album_id: into.id, artist_id: into.artist_id });
    this.#albums = this.#albums.filter((one) => one !== from);
  }

  #changePlaylist(method: string, at: string | undefined, part: string | undefined, entry: number, said: Said) {
    if (at === undefined) {
      const made = { id: this.#next++, name: said.playlist!.name, last_played_at: null, entries: [] };
      this.#playlists.push(made);
      this.#fill(made, said.track_ids!);
      return { id: made.id, name: made.name };
    }
    const playlist = this.#find(this.#playlists, Number(at));
    if (part === "track_order") {
      const order = said.playlist_track_ids!;
      if (new Set(order).size !== playlist.entries.length) throw invalid("must list every entry");
      playlist.entries = order.map((id) => playlist.entries.find((one) => one.playlist_track_id === id)!);
    } else if (part === "merge") {
      this.#playlists = this.#playlists.filter((one) => one.id !== said.source_playlist_id);
    } else if (part === "tracks" && method === "POST") {
      const held = new Set(playlist.entries.map(({ song }) => song));
      const added = said.track_ids!.filter((id) => !held.has(id));
      this.#fill(playlist, added);
      return { added: added.length, tracks_count: playlist.entries.length };
    } else if (part === "tracks") {
      playlist.entries = playlist.entries.filter((one) => one.playlist_track_id !== entry);
    } else if (method === "DELETE") {
      this.#playlists = this.#playlists.filter((one) => one !== playlist);
    } else playlist.name = said.playlist!.name;
    return null;
  }

  #fill(playlist: KeptPlaylist, songs: number[]) {
    playlist.entries.push(...songs.map((song) => ({ playlist_track_id: this.#next++, song })));
  }

  #tag({ taggable_id, name }: Said) {
    const tag = { tagging_id: this.#next++, name: name!, tag_type: "genre" };
    this.#find(this.#songs, taggable_id!).tags.push(tag);
    return { id: tag.tagging_id };
  }

  #untag(id: number) {
    for (const song of this.#songs) song.tags = song.tags.filter((tag) => tag.tagging_id !== id);
    return null;
  }

  // A song that goes leaves the playlists too.
  #dropSongs(ids: number[]) {
    for (const id of ids) this.#find(this.#songs, id);
    this.#songs = this.#songs.filter((song) => !ids.includes(song.id));
    for (const playlist of this.#playlists)
      playlist.entries = playlist.entries.filter((one) => !ids.includes(one.song));
    return null;
  }

  #dropAlbums(ids: number[]) {
    this.#dropSongs(this.#songs.filter((song) => ids.includes(song.album_id)).map((song) => song.id));
    this.#albums = this.#albums.filter((album) => !ids.includes(album.id));
  }

  #artistNamed(name: string): number {
    const found = this.#artists.find((one) => one.name.toLowerCase() === name.toLowerCase());
    if (found) return found.id;
    const made: KeptArtist = { id: this.#next++, name, category: "music", plays_count: 0 };
    this.#artists.push(made);
    return made.id;
  }

  #albumNamed(title: string, artist_id: number): number {
    const found = this.#albums.find((one) => one.title === title && one.artist_id === artist_id);
    if (found) return found.id;
    const made = { id: this.#next++, title, artist_id, year: null, genre: null, added_at: "", cover_id: null };
    this.#albums.push(made);
    return made.id;
  }

  #find<T extends { id: number }>(things: T[], id: number): T {
    const found = things.find((one) => one.id === id);
    if (!found) throw { kind: "not_found" };
    return found;
  }

  #on = (album: number) => this.#songs.filter((song) => song.album_id === album);
  #listed = (id: number) => this.#song(this.#find(this.#songs, id));

  #song = ({ id, title, album_id, artist_id, duration }: KeptSong): ListedTrack => {
    const album = this.#find(this.#albums, album_id);
    return {
      id,
      title,
      artist: this.#find(this.#artists, artist_id).name,
      artist_id,
      album: album.title,
      album_id,
      cover_id: album.cover_id,
      duration,
      gain_db: -6,
      has_audio: true,
    };
  };

  #album = (album: KeptAlbum): ListedAlbum => ({
    ...album,
    artist: this.#find(this.#artists, album.artist_id).name,
    songs_count: this.#on(album.id).length,
  });

  #songDetail = ({ album_id, artist_id, ...song }: KeptSong) => ({
    ...song,
    tags: [...song.tags],
    album: { id: album_id, title: this.#find(this.#albums, album_id).title },
    artist: { id: artist_id, name: this.#find(this.#artists, artist_id).name },
    bitrate: 320,
    file_format: "mp3",
    file_size: 4_812_334,
    has_audio: true,
  });

  #albumDetail = ({ id, title, artist_id, year, genre }: KeptAlbum) => ({
    id,
    title,
    year,
    genre,
    artist: { id: artist_id, name: this.#find(this.#artists, artist_id).name },
    tracks_count: this.#on(id).length,
  });
}
