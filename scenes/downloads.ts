import type { Download, DownloadNews, DownloadServer } from "../src/lib/server";

const STEP = 80;

// Songs that come by themselves, one after another. Every seventh song never does.
export function pretendDownloads(): DownloadServer {
  const ears = new Set<(news: DownloadNews) => void>();
  const all = new Map<number, Download>();
  let timer: ReturnType<typeof setInterval> | undefined;

  const tell = (downloads: Download[], gone: number[] = []) => {
    for (const one of downloads) all.set(one.song.id, one);
    for (const id of gone) all.delete(id);
    ears.forEach((ear) => ear({ going: timer !== undefined, downloads, gone }));
  };
  const halt = () => {
    clearInterval(timer);
    timer = undefined;
  };
  const those = (kind: Download["keeping"]["kind"]) => [...all.values()].filter(({ keeping }) => keeping.kind === kind);
  const step = () => {
    const now = those("coming")[0] ?? those("waiting")[0];
    if (!now) {
      halt();
      return tell([]);
    }
    const percent = now.keeping.kind === "coming" ? now.keeping.percent + 10 : 0;
    if (now.song.id % 7 === 0) tell([{ ...now, keeping: { kind: "failed", error: { kind: "not_found" } } }]);
    else if (percent > 100) tell([{ ...now, keeping: { kind: "kept", size: (now.song.duration ?? 60) * 40_000 } }]);
    else tell([{ ...now, keeping: { kind: "coming", percent } }]);
  };
  const go = () => void (timer ??= setInterval(step, STEP));
  const wait = (downloads: Download[]) => tell(downloads.map((one) => ({ ...one, keeping: { kind: "waiting" } })));

  return {
    all: async () => [...all.values()],
    add: async (songs) => {
      go();
      wait(songs.map((song) => ({ song, keeping: { kind: "waiting" } })));
    },
    again: async () => {
      go();
      wait(those("failed"));
    },
    stop: async () => {
      halt();
      wait(those("coming"));
    },
    remove: async (ids) => tell([], ids),
    revise: async (songs) => tell(songs.flatMap((song) => (all.has(song.id) ? [{ ...all.get(song.id)!, song }] : []))),
    hear: (ear) => {
      ears.add(ear);
      return () => void ears.delete(ear);
    },
  };
}
