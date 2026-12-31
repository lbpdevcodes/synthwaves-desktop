import { useQuery } from "@tanstack/react-query";
import { createContext, useContext, type ReactNode } from "react";
import { Mosaic } from "../components/cover";
import { HeartIcon } from "../components/icons";
import { useKept } from "../lib/preference";
import { useLibrary, type ListedPlaylist } from "../library";

type Id = ListedPlaylist["id"];

interface Pins {
  ids: Id[];
  has(id: Id): boolean;
  toggle(id: Id): void;
  forget(id: Id): void;
}

const PinsContext = createContext<Pins | null>(null);

const isIds = (value: unknown): value is Id[] =>
  Array.isArray(value) && value.every((id) => id === "favorites" || typeof id === "number");

// The playlists kept in the sidebar, on this computer. Favorites is there to begin with.
export function PinsProvider({ children }: { children: ReactNode }) {
  const [ids, keep] = useKept<Id[]>("pins", ["favorites"], isIds);
  const has = (id: Id) => ids.includes(id);
  const forget = (id: Id) => has(id) && keep(ids.filter((pinned) => pinned !== id));
  const toggle = (id: Id) => (has(id) ? forget(id) : keep([...ids, id]));
  return <PinsContext.Provider value={{ ids, has, toggle, forget }}>{children}</PinsContext.Provider>;
}

export function usePins(): Pins {
  const pins = useContext(PinsContext);
  if (!pins) throw new Error("usePins needs a PinsProvider");
  return pins;
}

// A playlist deleted elsewhere is simply not there.
export function usePinnedPlaylists(): ListedPlaylist[] {
  const { data: playlists = [] } = useQuery(useLibrary().playlists);
  return usePins().ids.flatMap((id) => playlists.find((playlist) => playlist.id === id) ?? []);
}

export const PinPicture = ({ playlist, className }: { playlist: ListedPlaylist; className: string }) =>
  playlist.id === "favorites" ? (
    <HeartIcon className={`${className} text-primary-strong`} />
  ) : (
    <Mosaic ids={playlist.cover_ids.slice(0, 1)} className={`${className} rounded-sm`} />
  );
