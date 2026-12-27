import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { Finder, type Goal as Listed } from "../components/finder";
import { useLibrary } from "../library";
import { matches } from "../lists/matches";
import { PLACES } from "./sidebar";

// Of each kind, so that one of them can't push the others off.
const EACH = 4;
const REST = 150;

interface Goal extends Listed {
  to: string;
  song?: number;
}

const PAGES: Goal[] = PLACES.map(({ to, name }) => ({ key: to, name, kind: "Page", to }));

// Everything whose name fits what is typed. Songs come from the server, and the rest is already here.
function useGoals(typed: string): Goal[] {
  const library = useLibrary();
  const { data: playlists = [] } = useQuery(library.playlists);
  const { data: artists = [] } = useQuery(library.artists);
  const { data: albums = [] } = useQuery(library.albums);
  const [asked, setAsked] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setAsked(typed.trim()), REST);
    return () => clearTimeout(timer);
  }, [typed]);
  const { data: found } = useQuery({
    ...library.search(asked),
    enabled: asked.length > 1,
    placeholderData: keepPreviousData,
  });

  const some = (goals: Goal[]) => matches(goals, typed, ({ name }) => name).slice(0, EACH);
  return [
    ...some(PAGES),
    ...some(playlists.map(({ id, name }) => ({ key: `p${id}`, name, kind: "Playlist", to: `/playlists/${id}` }))),
    ...some(artists.map(({ id, name }) => ({ key: `a${id}`, name, kind: "Artist", to: `/artists/${id}` }))),
    ...some(
      albums.map(({ id, title, artist }) => ({
        key: `l${id}`,
        name: title,
        kind: `Album by ${artist}`,
        to: `/albums/${id}`,
      })),
    ),
    ...some(
      (found?.songs ?? []).map(({ id, title, artist, album_id }) => ({
        key: `s${id}`,
        name: title,
        kind: `Song by ${artist}`,
        to: `/albums/${album_id}`,
        song: id,
      })),
    ),
  ];
}

// Type a few letters of anything, and Return goes there.
export function Jump({ onClose }: { onClose(): void }) {
  const navigate = useNavigate();
  const [typed, setTyped] = useState("");
  const [before] = useState(() => document.activeElement as HTMLElement | null);
  const goals = useGoals(typed);
  return (
    <Finder
      label="Go to"
      placeholder="Go to a playlist, artist, album or song"
      typed={typed}
      onTyped={setTyped}
      goals={goals}
      onPick={(goal) => {
        onClose();
        void navigate(goal.to, goal.song === undefined ? {} : { state: { song: goal.song } });
      }}
      onLeave={() => {
        onClose();
        before?.focus({ preventScroll: true });
      }}
    >
      {typed.trim() !== "" && goals.length === 0 && <p>Nothing starts with “{typed.trim()}”.</p>}
    </Finder>
  );
}
