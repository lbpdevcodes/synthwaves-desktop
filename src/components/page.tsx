import type { UseQueryResult } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useNavigate } from "react-router";
import { useDownloads } from "../downloads";
import { isOffline, wordsFor } from "../lib/trouble";
import { usePlaySongs } from "../library";
import type { ListedTrack } from "../player/queue";
import { TextButton } from "./buttons";
import { PlayIcon, ShuffleIcon } from "./icons";

export const PageTitle = ({ children }: { children: ReactNode }) => (
  <h1 className="pb-4 font-display text-3xl font-semibold">{children}</h1>
);

export function Shelf({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="pb-7">
      <h2 className="pb-2 font-display text-xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export const Note = ({ children }: { children: ReactNode }) => <p className="py-6 text-muted">{children}</p>;

// The top of an album, a playlist or an artist: its picture, its name and the ways to play it.
export function ListHeader({
  picture,
  title,
  detail,
  songs,
  beside,
}: {
  picture: ReactNode;
  title: string;
  detail: ReactNode;
  songs: ListedTrack[];
  beside?: ReactNode;
}) {
  const play = usePlaySongs();
  const nothing = !songs.some((song) => song.has_audio);
  return (
    <header className="flex flex-wrap items-end gap-5 pb-5">
      {picture}
      <div className="min-w-60 flex-1">
        <h1 className="line-clamp-2 pb-1 font-display text-4xl/10 font-semibold text-balance">{title}</h1>
        <p className="truncate pt-1 text-muted">{detail}</p>
        <div className="flex flex-wrap items-center gap-2 pt-4 touch:gap-1.5">
          <TextButton main disabled={nothing} onClick={() => play.inOrder(songs)}>
            <PlayIcon className="size-4" /> Play all
          </TextButton>
          <TextButton disabled={nothing} onClick={() => play.mixed(songs)}>
            <ShuffleIcon className="size-4" /> Shuffle
          </TextButton>
          {beside}
        </div>
      </div>
    </header>
  );
}

// What a page shows once its data is here, with the wait and the failure said the same way everywhere.
export function Loaded<T>({
  query,
  what,
  whole = false,
  children,
}: {
  query: UseQueryResult<T>;
  what: string;
  // Whether it is the whole page, whose title comes with the data.
  whole?: boolean;
  children(data: T): ReactNode;
}) {
  const { kept } = useDownloads();
  const navigate = useNavigate();
  if (query.data !== undefined) return children(query.data);
  if (query.isPending) return <Note>Loading {what}…</Note>;
  return (
    <div className="flex flex-col items-start gap-3 py-6" role="alert">
      {whole && <PageTitle>Couldn't load {what}</PageTitle>}
      <p>
        {!whole && `Couldn't load ${what}. `}
        {wordsFor(query.error)}
      </p>
      <div className="flex gap-2">
        <TextButton onClick={() => void query.refetch()}>Try again</TextButton>
        {isOffline(query.error) && kept.length > 0 && (
          <TextButton onClick={() => void navigate("/downloads")}>Go to Downloads</TextButton>
        )}
      </div>
    </div>
  );
}
