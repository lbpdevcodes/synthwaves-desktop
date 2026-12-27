import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useMatch, useNavigate } from "react-router";
import { Dialog } from "../components/dialog";
import { useDownloadItem } from "../components/download";
import { Field } from "../components/fields";
import { Finder, type Goal } from "../components/finder";
import type { MenuItem } from "../components/menu";
import { usePins } from "../frame/pins";
import { useLibrary, type ListedPlaylist } from "../library";
import { matches } from "../lists/matches";
import { recentlyPlayedFirst } from "../orders";
import { counted } from "../words";
import { useOverThePage } from "./over-the-page";
import { isOwn, usePlaylistEdits, type OwnId } from "./playlists";

type Named = Pick<ListedPlaylist, "id" | "name">;
interface Own {
  id: OwnId;
  name: string;
}
interface Leaving {
  onLeave(): void;
}

function NameDialog({
  title,
  action,
  first = "",
  onName,
  onLeave,
}: Leaving & { title: string; action: string; first?: string; onName(name: string): Promise<unknown> }) {
  const [name, setName] = useState(first);
  return (
    <Dialog
      title={title}
      action={action}
      ready={name.trim() !== ""}
      onDone={() => onName(name.trim())}
      onLeave={onLeave}
    >
      <Field label="Name" value={name} onChange={setName} />
    </Dialog>
  );
}

// One of the playlists somebody made, by its first letters.
function PlaylistFinder({
  label,
  without,
  onPick,
  onMake,
  onLeave,
}: Leaving & {
  label: string;
  without?: OwnId;
  onPick(playlist: Own): void;
  // Offers a new one by the name typed, when none has it.
  onMake?(name: string): void;
}) {
  const { data: playlists = [] } = useQuery(useLibrary().playlists);
  const [typed, setTyped] = useState("");
  const name = typed.trim();
  const own = recentlyPlayedFirst(playlists).flatMap(({ id, name, tracks_count }) =>
    isOwn(id) && id !== without
      ? [{ key: String(id), name, kind: counted(tracks_count, "song"), pick: () => onPick({ id, name }) }]
      : [],
  );
  const found = name ? matches(own, name, (one) => one.name) : own;
  const taken = own.some((one) => one.name.toLowerCase() === name.toLowerCase());
  const goals: (Goal & { pick(): void })[] =
    onMake && name && !taken
      ? [...found, { key: "new", name: `Make a new playlist, “${name}”`, kind: "", pick: () => onMake(name) }]
      : found;
  return (
    <Finder
      label={label}
      placeholder={onMake ? "Find a playlist, or name a new one" : "Find a playlist"}
      typed={typed}
      onTyped={setTyped}
      goals={goals}
      onPick={(goal) => goal.pick()}
      onLeave={onLeave}
    >
      {goals.length === 0 && <p>{name ? `No playlist starts with “${name}”.` : "There is no other playlist."}</p>}
    </Finder>
  );
}

export function useNewPlaylist() {
  const { open } = useOverThePage();
  const edits = usePlaylistEdits();
  const navigate = useNavigate();
  return () =>
    open((leave) => (
      <NameDialog
        title="New playlist"
        action="Create"
        onName={async (name) => {
          const { id } = await edits.create(name, []);
          leave();
          void navigate(`/playlists/${id}`);
        }}
        onLeave={leave}
      />
    ));
}

export function useAddToPlaylist() {
  const { open, tell, tellTrouble } = useOverThePage();
  const edits = usePlaylistEdits();
  return (songs: number[]) =>
    open((leave) => {
      const run = (edit: Promise<string>) => {
        leave();
        edit.then(tell, tellTrouble);
      };
      return (
        <PlaylistFinder
          label="Add to playlist"
          onPick={({ id, name }) => run(edits.add(id, songs).then((added) => addedWords(name, added, songs.length)))}
          onMake={(name) =>
            run(edits.create(name, songs).then(() => `Made “${name}” with ${counted(songs.length, "song")}.`))
          }
          onLeave={leave}
        />
      );
    });
}

function addedWords(name: string, added: number, of: number): string {
  if (added === 0) return `“${name}” had ${of === 1 ? "this song" : "these songs"} already.`;
  const rest = added < of ? " The others were there already." : "";
  return `Added ${counted(added, "song")} to “${name}”.${rest}`;
}

// What can be done with a playlist, from its page or its cover.
export function usePlaylistMenu() {
  const library = useLibrary();
  const download = useDownloadItem();
  const over = useOverThePage();
  const edits = usePlaylistEdits();
  const pins = usePins();
  const navigate = useNavigate();
  const here = useMatch("/playlists/:id")?.params.id;

  const rename = ({ id, name }: Own) =>
    over.open((leave) => (
      <NameDialog
        title={`Rename “${name}”`}
        action="Rename"
        first={name}
        onName={async (next) => {
          await edits.rename(id, next);
          leave();
        }}
        onLeave={leave}
      />
    ));
  const gone = (id: OwnId) => {
    pins.forget(id);
    if (here === String(id)) void navigate("/playlists", { replace: true });
  };
  const remove = ({ id, name }: Own) =>
    over.open((leave) => (
      <Dialog
        title={`Delete “${name}”?`}
        action="Delete"
        danger
        careful
        onDone={async () => {
          await edits.remove(id);
          leave();
          gone(id);
        }}
        onLeave={leave}
      >
        <p className="text-muted">Its songs stay in your library. This can't be undone.</p>
      </Dialog>
    ));
  const mergeInto = (into: Own) =>
    over.open((leave) => (
      <PlaylistFinder
        label={`Merge into “${into.name}”`}
        without={into.id}
        onPick={(from) => askToMerge(from, into)}
        onLeave={leave}
      />
    ));
  const askToMerge = (from: Own, into: Own) =>
    over.open((leave) => (
      <Dialog
        title={`Merge “${from.name}” into “${into.name}”?`}
        action="Merge"
        danger
        careful
        onDone={async () => {
          await edits.merge(from.id, into.id);
          leave();
          pins.forget(from.id);
          over.tell(`“${into.name}” has the songs of “${from.name}” now.`);
        }}
        onLeave={leave}
      >
        <p className="text-muted">
          Songs it doesn't have yet are added at its end, and “{from.name}” is deleted. This can't be undone.
        </p>
      </Dialog>
    ));

  return ({ id, name }: Named): MenuItem[] => [
    { name: pins.has(id) ? "Unpin from sidebar" : "Pin to sidebar", onPick: () => pins.toggle(id) },
    download(library.playlist(id), ({ tracks }) => tracks),
    ...(isOwn(id)
      ? [
          { name: "Rename…", apart: true, onPick: () => rename({ id, name }) },
          { name: "Merge another playlist into this…", onPick: () => mergeInto({ id, name }) },
          { name: "Delete…", apart: true, onPick: () => remove({ id, name }) },
        ]
      : []),
  ];
}
