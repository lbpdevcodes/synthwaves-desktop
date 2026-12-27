import { createContext, useContext, useEffect, useMemo, useReducer, type ReactNode } from "react";
import { useOverThePage } from "./editing/over-the-page";
import { useServer } from "./lib/context";
import type { Download, DownloadNews } from "./lib/server";
import { asQueued, type ListedTrack, type Revision } from "./player/queue";

interface State {
  // Null until this computer has said what it has.
  songs: Map<number, Download> | null;
  going: boolean;
}
type News = DownloadNews | { before: Download[] };

function heard({ songs: known, going }: State, news: News): State {
  const songs = new Map(known);
  if ("before" in news) {
    // What was asked for at the start is older than anything heard since.
    return { songs: new Map([...news.before.map((one) => [one.song.id, one] as const), ...songs]), going };
  }
  for (const one of news.downloads) songs.set(one.song.id, one);
  for (const id of news.gone) songs.delete(id);
  return { songs: known && songs, going: news.going };
}

const Context = createContext<State | null>(null);

// What is on this computer, and on its way there.
export function DownloadsProvider({ children }: { children: ReactNode }) {
  const { downloads } = useServer();
  const [state, hear] = useReducer(heard, { songs: null, going: false });
  useEffect(() => {
    let here = true;
    const deaf = downloads.hear(hear);
    // Without the list the app is as it was before there were downloads.
    const before = downloads.all().catch(() => []);
    void before.then((before) => here && hear({ before }));
    return () => {
      here = false;
      deaf();
    };
  }, [downloads]);
  return <Context value={state}>{children}</Context>;
}

const is =
  (...kinds: Download["keeping"]["kind"][]) =>
  ({ keeping }: Download) =>
    kinds.includes(keeping.kind);

// How a list of songs stands, as one thing to download.
export type Standing = "here" | "coming" | "not here";

export function useDownloads() {
  const state = useContext(Context);
  if (!state) throw new Error("useDownloads needs a DownloadsProvider");
  const { downloads: server } = useServer();
  const { tellTrouble } = useOverThePage();
  const { songs, going } = state;

  return useMemo(() => {
    const all = [...(songs?.values() ?? [])];
    const or = (asked: Promise<void>) => asked.catch(tellTrouble);
    const isKept = (id: number) => songs?.get(id)?.keeping.kind === "kept";
    const isComing = (id: number) => {
      const one = songs?.get(id);
      return going && one !== undefined && is("waiting", "coming")(one);
    };
    // One without a file is nothing to download.
    const heard = (list: ListedTrack[]) => list.filter((song) => song.has_audio);
    const missing = (list: ListedTrack[]) => heard(list).filter(({ id }) => !isKept(id));
    return {
      known: songs !== null,
      going,
      kept: all.filter(is("kept")),
      left: all.filter(is("waiting", "coming")),
      failed: all.filter(is("failed")),
      isKept,
      isComing,
      missing,
      standing: (list: ListedTrack[]): Standing => {
        const wanted = missing(list);
        if (!wanted.length) return heard(list).length ? "here" : "not here";
        return wanted.every(({ id }) => isComing(id)) ? "coming" : "not here";
      },
      add: (list: ListedTrack[]) =>
        or(server.add(missing(list).map((song) => ({ ...asQueued(song), has_audio: true })))),
      remove: (ids: number[]) => or(server.remove(ids.filter((id) => songs?.has(id)))),
      again: () => or(server.again()),
      stop: () => or(server.stop()),
      // After songs were edited or deleted, as the queue is told.
      revise: (revise: Revision) => {
        const results = all.map(({ song }) => [song, revise(song)] as const);
        const gone = results.flatMap(([song, next]) => (next ? [] : [song.id]));
        const edited = results.flatMap(([song, next]) => (next && next !== song ? [{ ...next, has_audio: true }] : []));
        if (gone.length) void or(server.remove(gone));
        if (edited.length) void or(server.revise(edited));
      },
    };
  }, [songs, going, server, tellTrouble]);
}
