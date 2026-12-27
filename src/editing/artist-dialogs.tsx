import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useMatch, useNavigate } from "react-router";
import { Dialog } from "../components/dialog";
import { ChoiceField, Field } from "../components/fields";
import type { MenuItem } from "../components/menu";
import { useLibrary, type Artist, type ListedArtist } from "../library";
import { counted } from "../words";
import { changesIn } from "./drafts";
import { ownAlbums, useLibraryEdits } from "./library-edits";
import { MergeFinder, type Mergeable } from "./merge-finder";
import { useOverThePage } from "./over-the-page";
import { Reading } from "./reading";

export type NamedArtist = Pick<ListedArtist, "id" | "name" | "category">;

const KINDS = [
  { value: "music", name: "Music" },
  { value: "podcast", name: "Podcast" },
];

function ArtistForm({ artist, onLeave }: { artist: NamedArtist; onLeave(): void }) {
  const edits = useLibraryEdits();
  const before = { name: artist.name, category: artist.category as string };
  const [draft, setDraft] = useState(before);
  const save = async () => {
    const changes = changesIn(before, draft, { needed: { name: "An artist needs a name" } });
    if (Object.keys(changes).length) await edits.saveArtist(artist.id, changes);
    onLeave();
  };
  return (
    <Dialog title={`Edit “${artist.name}”`} action="Save" keeps onDone={save} onLeave={onLeave}>
      <Field label="Name" value={draft.name} onChange={(name) => setDraft({ ...draft, name })} />
      <ChoiceField
        label="Kind"
        choices={KINDS}
        value={draft.category}
        onChange={(category) => setDraft({ ...draft, category })}
      />
    </Dialog>
  );
}

function ArtistFinder({
  into,
  onPick,
  onLeave,
}: {
  into: NamedArtist;
  onPick(from: Mergeable): void;
  onLeave(): void;
}) {
  const { data = [] } = useQuery(useLibrary().artists);
  const others = data
    .filter(({ id }) => id !== into.id)
    .map(({ id, name, songs_count }) => ({ key: String(id), id, name, kind: counted(songs_count, "song") }));
  return (
    <MergeFinder
      label={`Merge into “${into.name}”`}
      placeholder="Find an artist"
      all={others}
      likely={others}
      onPick={onPick}
      onLeave={onLeave}
    />
  );
}

// Everything that goes with an artist: their songs wherever they are, and every song on their albums.
function goesWith(artist: Artist): string {
  const albums = ownAlbums(artist);
  const own = new Set(albums.map(({ id }) => id));
  const elsewhere = artist.songs.filter(({ album_id }) => !own.has(album_id)).length;
  const songs = albums.reduce((total, album) => total + album.songs_count, elsewhere);
  return `${counted(albums.length, "album")} and ${counted(songs, "song")}`;
}

// What can be done with an artist, from their page or their picture.
export function useArtistMenu() {
  const { open, tell } = useOverThePage();
  const edits = useLibraryEdits();
  const navigate = useNavigate();
  const here = useMatch("/artists/:id")?.params.id;

  const edit = (artist: NamedArtist) =>
    open((leave) => (
      <Reading title={`Edit “${artist.name}”`} action="Save" ask={() => edits.artistWhole(artist.id)} onLeave={leave}>
        {(now) => <ArtistForm artist={now} onLeave={leave} />}
      </Reading>
    ));
  const askToMerge = (from: Mergeable, into: NamedArtist) =>
    open((leave) => (
      <Dialog
        title={`Merge “${from.name}” into “${into.name}”?`}
        action="Merge"
        danger
        careful
        onDone={async () => {
          await edits.mergeArtist(from.id, into.id);
          leave();
          tell(`“${into.name}” has the songs of “${from.name}” now.`);
        }}
        onLeave={leave}
      >
        <p className="text-muted">
          All their albums and songs go to “{into.name}”. Albums both have become one, and “{from.name}” is deleted.
          This can't be undone.
        </p>
      </Dialog>
    ));
  const merge = (into: NamedArtist) =>
    open((leave) => <ArtistFinder into={into} onPick={(from) => askToMerge(from, into)} onLeave={leave} />);
  const remove = ({ id, name }: NamedArtist) =>
    open((leave) => (
      <Reading title={`Delete “${name}”?`} action="Delete" ask={() => edits.artistWhole(id)} onLeave={leave}>
        {(artist) => (
          <Dialog
            title={`Delete “${name}”?`}
            action="Delete"
            danger
            careful
            onDone={async () => {
              await edits.deleteArtist(artist);
              leave();
              if (here === String(id)) void navigate("/artists", { replace: true });
            }}
            onLeave={leave}
          >
            <p className="text-muted">
              The artist goes, with {goesWith(artist)}, audio files too. Guests' songs on their albums are counted. This
              can't be undone.
            </p>
          </Dialog>
        )}
      </Reading>
    ));

  return (artist: NamedArtist): MenuItem[] => [
    { name: "Edit…", onPick: () => edit(artist) },
    { name: "Merge another artist into this…", onPick: () => merge(artist) },
    { name: "Delete…", apart: true, onPick: () => remove(artist) },
  ];
}
