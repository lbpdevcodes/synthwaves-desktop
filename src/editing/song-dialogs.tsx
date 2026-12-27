import { useRef, useState } from "react";
import { Dialog } from "../components/dialog";
import { ChoiceField, Field, LongField, type Choice } from "../components/fields";
import { wordsFor } from "../lib/trouble";
import { clock } from "../player/clock";
import { counted } from "../words";
import { changesIn, genresIn, refused, type Draft } from "./drafts";
import { useLibraryEdits, type SongDetail, type Tag } from "./library-edits";
import { useOverThePage } from "./over-the-page";
import { Reading } from "./reading";

const RULES = {
  needed: {
    title: "A song needs a title",
    artist_name: "A song needs an artist",
    album_title: "A song needs an album",
  },
  whole: { track_number: "The track number", disc_number: "The disc number", release_year: "The year" },
};

// Those the server's own clients offer.
const LANGUAGES = "ar cs da de el en es fa fi fr he hi hu id it ja ko nl no pl pt ro ru sv th tr vi zh".split(" ");
const nameOf = new Intl.DisplayNames(["en"], { type: "language" });
const LANGUAGE_CHOICES: Choice[] = LANGUAGES.map((value) => ({ value, name: nameOf.of(value) ?? value })).sort((a, b) =>
  a.name.localeCompare(b.name),
);
const RATING_CHOICES: Choice[] = [
  { value: "explicit", name: "Explicit" },
  { value: "clean", name: "Clean" },
];
// With none first, and what the song has now if it is another.
const withNone = (choices: Choice[], now: string): Choice[] => [
  { value: "", name: "None" },
  ...choices,
  ...(now && !choices.some(({ value }) => value === now) ? [{ value: now, name: now }] : []),
];

const written = (value: string | number | null) => String(value ?? "");
const draftOf = (song: SongDetail) => ({
  title: song.title,
  artist_name: song.artist.name,
  album_title: song.album.title,
  track_number: written(song.track_number),
  disc_number: written(song.disc_number),
  release_year: written(song.release_year),
  language: written(song.language),
  content_rating: written(song.content_rating),
  lyrics: written(song.lyrics),
});
const genresOf = ({ tags }: SongDetail) => tags.filter(({ tag_type }) => tag_type === "genre");

const aboutFile = ({ duration, file_format, bitrate, file_size }: SongDetail) =>
  [
    duration !== null && clock(duration),
    file_format?.toUpperCase(),
    bitrate && `${bitrate} kbps`,
    file_size && `${(file_size / 1_000_000).toFixed(1)} MB`,
  ]
    .filter(Boolean)
    .join(", ");

function SongForm({ song, onLeave }: { song: SongDetail; onLeave(): void }) {
  const edits = useLibraryEdits();
  const { tell } = useOverThePage();
  const [draft, setDraft] = useState(() => draftOf(song));
  const [genres, setGenres] = useState(() =>
    genresOf(song)
      .map(({ name }) => name)
      .join(", "),
  );
  // What the server has by now. A save that stopped halfway goes on from there.
  const saved = useRef(song);
  const tags = useRef<Pick<Tag, "name" | "tagging_id">[]>(genresOf(song));

  const set = (field: keyof typeof draft) => ({
    value: draft[field],
    onChange: (value: string) => setDraft((now) => ({ ...now, [field]: value })),
  });

  const saveGenres = async () => {
    const wanted = genresIn(genres);
    for (const tag of tags.current.filter(({ name }) => !wanted.includes(name))) {
      await edits.untag(tag as Tag);
      tags.current = tags.current.filter((one) => one !== tag);
    }
    for (const name of wanted.filter((name) => !tags.current.some((tag) => tag.name === name))) {
      const { id } = (await edits.tag(song.id, name)) as { id: number };
      tags.current = [...tags.current, { name, tagging_id: id }];
    }
  };
  const save = async () => {
    const changes = changesIn(draftOf(saved.current) as Draft, draft as Draft, RULES);
    const before = saved.current.album.id;
    if (Object.keys(changes).length) saved.current = await edits.saveSong(song.id, changes);
    try {
      await saveGenres();
    } catch (error) {
      throw refused(`Everything but the genres is saved. ${wordsFor(error)}`);
    } finally {
      edits.albumChanged(saved.current.album.id);
    }
    onLeave();
    const { title, album, artist } = saved.current;
    if (album.id !== before) tell(`“${title}” is on “${album.title}” by ${artist.name} now.`);
  };

  return (
    <Dialog title={`Edit “${song.title}”`} action="Save" wide keeps onDone={save} onLeave={onLeave}>
      <Field label="Title" {...set("title")} />
      <div className="field-row">
        <Field label="Artist" {...set("artist_name")} />
        <Field label="Album" {...set("album_title")} />
      </div>
      <div className="field-row">
        <Field label="Track" number {...set("track_number")} />
        <Field label="Disc" number {...set("disc_number")} />
        <Field label="Year" number {...set("release_year")} />
      </div>
      <Field label="Genres" value={genres} onChange={setGenres} note="With commas between them." />
      <div className="field-row">
        <ChoiceField
          label="Language"
          choices={withNone(LANGUAGE_CHOICES, written(song.language))}
          {...set("language")}
        />
        <ChoiceField
          label="Rating"
          choices={withNone(RATING_CHOICES, written(song.content_rating))}
          {...set("content_rating")}
        />
      </div>
      <LongField label="Lyrics" {...set("lyrics")} />
      <p className="text-[13px] text-muted">{aboutFile(song)}</p>
    </Dialog>
  );
}

interface Named {
  id: number;
  title: string;
}

function DeleteSongs({ songs, onLeave }: { songs: Named[]; onLeave(): void }) {
  const edits = useLibraryEdits();
  const [gone, setGone] = useState<ReadonlySet<number>>(new Set());
  const one = songs.length === 1;
  const remove = async () => {
    let now = gone;
    try {
      await edits.deleteSongs(
        songs.map(({ id }) => id).filter((id) => !gone.has(id)),
        (id) => setGone((now = new Set([...now, id]))),
      );
    } catch (error) {
      throw now.size ? refused(`Deleted ${now.size} of ${counted(songs.length, "song")}. ${wordsFor(error)}`) : error;
    }
    onLeave();
  };
  return (
    <Dialog
      title={one ? `Delete “${songs[0]!.title}” from your library?` : `Delete ${songs.length} songs from your library?`}
      action="Delete"
      danger
      careful
      onDone={remove}
      onLeave={onLeave}
    >
      <p className="text-muted">
        {one ? "The song and its audio file are" : "The songs and their audio files are"} deleted everywhere, and{" "}
        {one ? "it leaves" : "they leave"} your playlists. This can't be undone.
      </p>
      {gone.size > 0 && (
        <p className="tabular-nums">
          {gone.size} of {songs.length} deleted
        </p>
      )}
    </Dialog>
  );
}

export function useSongDialogs() {
  const { open } = useOverThePage();
  const edits = useLibraryEdits();
  return {
    edit: ({ id, title }: Named) =>
      open((leave) => (
        <Reading title={`Edit “${title}”`} action="Save" ask={() => edits.song(id)} onLeave={leave}>
          {(song) => <SongForm song={song} onLeave={leave} />}
        </Reading>
      )),
    // A playlist can hold a song twice, and it is deleted once.
    remove: (songs: Named[]) => {
      const each = [...new Map(songs.map((song) => [song.id, song])).values()];
      open((leave) => <DeleteSongs songs={each} onLeave={leave} />);
    },
  };
}
