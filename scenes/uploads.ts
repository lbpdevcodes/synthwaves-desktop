import type { HearsUploads, Upload, UploadServer } from "../src/lib/server";

const FILES = [
  "01 Night Signal.flac",
  "02 Coastline.mp3",
  "03 A Long Name That Goes On And On Past The Edge.m4a",
  "notes.mp3",
];
const STEP = 120;

// Files that go up by themselves, one after another. The last one always fails.
export function pretendUploads(): UploadServer {
  const ears = new Set<HearsUploads>();
  let all: Upload[] = [];
  let timer: ReturnType<typeof setInterval> | undefined;

  const tell = (uploads: Upload[]) => {
    all = all.map((one) => uploads.find(({ id }) => id === one.id) ?? one);
    ears.forEach((ear) => ear.changed({ going: timer !== undefined, uploads }));
  };
  const halt = () => {
    clearInterval(timer);
    timer = undefined;
  };
  const step = () => {
    const now =
      all.find(({ progress }) => progress.kind === "sending") ??
      all.find(({ progress }) => progress.kind === "waiting");
    if (!now) {
      halt();
      return tell([]);
    }
    const percent = now.progress.kind === "sending" ? now.progress.percent + 10 : 0;
    if (now.name === "notes.mp3") tell([{ ...now, progress: { kind: "failed", error: { kind: "not_music" } } }]);
    else if (percent > 100) tell([{ ...now, progress: { kind: "done", already_there: now.id % 4 === 2 } }]);
    else tell([{ ...now, progress: { kind: "sending", percent } }]);
  };
  const go = () => void (timer ??= setInterval(step, STEP));

  return {
    choose: async () => {
      const added = FILES.map((name, at): Upload => ({ id: all.length + at + 1, name, progress: { kind: "waiting" } }));
      all = [...all, ...added];
      go();
      tell(added);
    },
    again: async () => {
      go();
      tell(
        all
          .filter(({ progress }) => progress.kind === "failed")
          .map((one) => ({ ...one, progress: { kind: "waiting" } })),
      );
    },
    stop: async () => {
      halt();
      tell(
        all
          .filter(({ progress }) => progress.kind === "sending")
          .map((one) => ({ ...one, progress: { kind: "waiting" } })),
      );
    },
    clear: async () => {
      halt();
      all = [];
    },
    all: async () => all,
    hear: (ear) => {
      ears.add(ear);
      return () => void ears.delete(ear);
    },
  };
}
