import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useMatch, useNavigate } from "react-router";
import { TextButton } from "../components/buttons";
import { Cover } from "../components/cover";
import { Dialog } from "../components/dialog";
import { useDownloadItem } from "../components/download";
import { Field } from "../components/fields";
import type { MenuItem } from "../components/menu";
import { wordsFor } from "../lib/trouble";
import { useLibrary, type ListedAlbum } from "../library";
import { counted } from "../words";
import { changesIn, refused, type Draft } from "./drafts";
import { useLibraryEdits, type AlbumDetail } from "./library-edits";
import { MergeFinder, type Mergeable } from "./merge-finder";
import { useOverThePage } from "./over-the-page";
import { Reading } from "./reading";

export type NamedAlbum = Pick<ListedAlbum, "id" | "title" | "artist" | "artist_id" | "cover_id">;

const RULES = {
  needed: { title: "An album needs a title", artist_name: "An album needs an artist" },
  whole: { year: "The year" },
};
const draftOf = ({ title, artist, year, genre }: AlbumDetail) => ({
  title,
  artist_name: artist.name,
  year: String(year ?? ""),
  genre: genre ?? "",
});

const PICTURES = ["image/jpeg", "image/png", "image/gif", "image/webp"];
const MOST_BYTES = 10 * 1024 * 1024;

// A picture chosen, none any more, or the one there is.
type NewCover = File | "none" | null;

function CoverField({
  now,
  chosen,
  onChoose,
}: {
  now: number | null;
  chosen: NewCover;
  onChoose(cover: NewCover): void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [trouble, setTrouble] = useState("");
  const [link, setLink] = useState<string | null>(null);
  useEffect(() => {
    if (!(chosen instanceof File)) return setLink(null);
    const made = URL.createObjectURL(chosen);
    setLink(made);
    return () => URL.revokeObjectURL(made);
  }, [chosen]);

  const take = (file: File | undefined) => {
    if (!file) return;
    if (!PICTURES.includes(file.type)) return setTrouble("Choose a JPEG, PNG, GIF or WebP picture.");
    if (file.size > MOST_BYTES) return setTrouble("Choose a picture smaller than 10 MB.");
    setTrouble("");
    onChoose(file);
  };
  const has = chosen === null ? now !== null : chosen !== "none";
  return (
    <div className="flex items-center gap-4">
      {link ? (
        <img src={link} alt="" className="size-24 shrink-0 rounded-lg object-cover" />
      ) : (
        <Cover id={chosen === null ? now : null} className="size-24 rounded-lg" />
      )}
      <div className="grid min-w-0 gap-2">
        <div className="flex gap-2">
          <TextButton onClick={() => input.current!.click()}>Choose cover…</TextButton>
          {has && <TextButton onClick={() => onChoose(now === null ? null : "none")}>Remove cover</TextButton>}
        </div>
        {trouble ? (
          <p role="alert" className="text-danger">
            {trouble}
          </p>
        ) : (
          chosen instanceof File && <p className="truncate text-[13px] text-muted">{chosen.name}</p>
        )}
      </div>
      <input
        ref={input}
        type="file"
        aria-label="Cover picture"
        accept={PICTURES.join(",")}
        hidden
        onChange={(event) => {
          take(event.target.files?.[0]);
          // Choosing the same file again is a choice too.
          event.target.value = "";
        }}
      />
    </div>
  );
}

function AlbumForm({ album, cover, onLeave }: { album: AlbumDetail; cover: number | null; onLeave(): void }) {
  const edits = useLibraryEdits();
  const [draft, setDraft] = useState(() => draftOf(album));
  const [chosen, setChosen] = useState<NewCover>(null);
  // What the server has by now. A save that stopped halfway goes on from there.
  const saved = useRef(album);
  const set = (field: keyof typeof draft) => ({
    value: draft[field],
    onChange: (value: string) => setDraft((now) => ({ ...now, [field]: value })),
  });
  const save = async () => {
    const changes = changesIn(draftOf(saved.current) as Draft, draft as Draft, RULES);
    if (Object.keys(changes).length) saved.current = await edits.saveAlbum(album.id, changes);
    try {
      if (chosen instanceof File) await edits.setCover(album.id, chosen);
      if (chosen === "none") await edits.removeCover(album.id);
    } catch (error) {
      throw refused(`Everything but the cover is saved. ${wordsFor(error)}`);
    } finally {
      edits.albumChanged(album.id);
    }
    onLeave();
  };
  const moves = draft.artist_name.trim() !== album.artist.name;
  return (
    <Dialog title={`Edit “${album.title}”`} action="Save" wide keeps onDone={save} onLeave={onLeave}>
      <CoverField now={cover} chosen={chosen} onChoose={setChosen} />
      <Field label="Title" {...set("title")} />
      <Field
        label="Artist"
        {...set("artist_name")}
        note={moves && "Every song on it will be by this artist, guests' songs too."}
      />
      <div className="field-row">
        <Field label="Year" number {...set("year")} />
        <Field label="Genre" {...set("genre")} />
      </div>
    </Dialog>
  );
}

function AlbumFinder({ into, onPick, onLeave }: { into: NamedAlbum; onPick(from: Mergeable): void; onLeave(): void }) {
  const { data = [] } = useQuery(useLibrary().albums);
  const others = data.filter(({ id }) => id !== into.id);
  const goal = ({ id, title, artist }: ListedAlbum) => ({ key: String(id), id, name: title, kind: artist });
  return (
    <MergeFinder
      label={`Merge into “${into.title}”`}
      placeholder="Find an album"
      all={others.map(goal)}
      // The two halves of one album mostly have the same artist.
      likely={others.filter(({ artist_id }) => artist_id === into.artist_id).map(goal)}
      onPick={onPick}
      onLeave={onLeave}
    />
  );
}

// What can be done with an album, from its page or its cover.
export function useAlbumMenu() {
  const { open, tell } = useOverThePage();
  const edits = useLibraryEdits();
  const navigate = useNavigate();
  const here = useMatch("/albums/:id")?.params.id;
  const library = useLibrary();
  const download = useDownloadItem();

  const edit = ({ id, title, cover_id }: NamedAlbum) =>
    open((leave) => (
      <Reading title={`Edit “${title}”`} action="Save" ask={() => edits.album(id)} onLeave={leave}>
        {(album) => <AlbumForm album={album} cover={cover_id} onLeave={leave} />}
      </Reading>
    ));
  const askToMerge = (from: Mergeable, into: NamedAlbum) =>
    open((leave) => (
      <Dialog
        title={`Merge “${from.name}” into “${into.title}”?`}
        action="Merge"
        danger
        careful
        onDone={async () => {
          await edits.mergeAlbum(from.id, into.id);
          leave();
          tell(`“${into.title}” has the songs of “${from.name}” now.`);
        }}
        onLeave={leave}
      >
        <p className="text-muted">
          Its songs move to “{into.title}”, by {into.artist}, and “{from.name}” by {from.kind} is deleted. This can't be
          undone.
        </p>
      </Dialog>
    ));
  const merge = (into: NamedAlbum) =>
    open((leave) => <AlbumFinder into={into} onPick={(from) => askToMerge(from, into)} onLeave={leave} />);
  const remove = ({ id, title }: NamedAlbum) =>
    open((leave) => (
      <Reading title={`Delete “${title}”?`} action="Delete" ask={() => edits.albumWhole(id)} onLeave={leave}>
        {({ songs }) => (
          <Dialog
            title={`Delete “${title}”?`}
            action="Delete"
            danger
            careful
            onDone={async () => {
              await edits.deleteAlbum(id);
              leave();
              if (here === String(id)) void navigate("/albums", { replace: true });
            }}
            onLeave={leave}
          >
            <p className="text-muted">
              The album goes, with {counted(songs.length, "song")} and {songs.length === 1 ? "its" : "their"} audio
              files. This can't be undone.
            </p>
          </Dialog>
        )}
      </Reading>
    ));

  return (album: NamedAlbum): MenuItem[] => [
    download(library.album(album.id), ({ songs }) => songs),
    { name: "Edit…", apart: true, onPick: () => edit(album) },
    { name: "Merge another album into this…", onPick: () => merge(album) },
    { name: "Delete…", apart: true, onPick: () => remove(album) },
  ];
}
