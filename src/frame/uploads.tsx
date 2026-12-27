import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useReducer, useRef, useState } from "react";
import { IconButton, TextButton } from "../components/buttons";
import { ChevronDownIcon, ChevronUpIcon, CloseIcon } from "../components/icons";
import { useOverThePage } from "../editing/over-the-page";
import { useServer } from "../lib/context";
import type { Upload, UploadNews } from "../lib/server";
import { wordsFor } from "../lib/trouble";
import { WITHOUT_MUSIC } from "../library";
import { counted } from "../words";

const NOTHING_FOUND = "There's no music in that. The app takes MP3, FLAC, M4A, AAC, OGG, Opus and WAV files.";

interface Line {
  going: boolean;
  uploads: Map<number, Upload>;
}
type News = UploadNews | "cleared" | { before: Upload[] };

function heard(line: Line, news: News): Line {
  if (news === "cleared") return { going: false, uploads: new Map() };
  // What was asked for at the start is older than anything heard since.
  if ("before" in news) {
    const uploads = new Map([...news.before.map((one) => [one.id, one] as const), ...line.uploads]);
    return { going: line.going || news.before.some(({ progress }) => progress.kind === "sending"), uploads };
  }
  const uploads = new Map(line.uploads);
  for (const upload of news.uploads) uploads.set(upload.id, upload);
  return { going: news.going, uploads };
}

// The files on their way up, in a corner above the player. They go on wherever somebody goes.
export function Uploads({ besideQueue, watching }: { besideQueue: boolean; watching: boolean }) {
  const { uploads: server } = useServer();
  const { tell } = useOverThePage();
  const [{ going, uploads }, hear] = useReducer(heard, { going: false, uploads: new Map() });
  const [dropping, setDropping] = useState(false);
  const [shown, show] = useState(true);

  useEffect(() => {
    let here = true;
    const deaf = server.hear({ changed: hear, dropping: setDropping, nothing: () => tell(NOTHING_FOUND) });
    void server.all().then((before) => here && hear({ before }));
    return () => {
      here = false;
      deaf();
    };
  }, [server, tell]);

  const all = [...uploads.values()];
  useNewSongs(going, all.filter(isNew).length);

  return (
    <>
      {/* It would lie on the film. */}
      {all.length > 0 && !watching && (
        <section aria-label="Uploads" className={`uploads ${besideQueue ? "right-84" : "right-4"}`}>
          <header className="flex h-11 shrink-0 items-center gap-1 pr-1.5 pl-4">
            <h2 className="mr-auto truncate font-semibold">{summary(going, all)}</h2>
            <IconButton label={shown ? "Hide files" : "Show files"} tip="above-right" onClick={() => show(!shown)}>
              {shown ? <ChevronDownIcon /> : <ChevronUpIcon />}
            </IconButton>
            {!going && (
              <IconButton
                label="Close"
                tip="above-right"
                onClick={() => {
                  void server.clear();
                  hear("cleared");
                }}
              >
                <CloseIcon />
              </IconButton>
            )}
          </header>
          {shown && (
            <ul className="min-h-0 overflow-y-auto border-t border-line px-4 py-1">
              {all.map((upload) => (
                <Row key={upload.id} upload={upload} />
              ))}
            </ul>
          )}
          <Answer going={going} all={all} />
        </section>
      )}
      {dropping && (
        <div className="drop-here">
          <p>Drop music to upload it</p>
        </div>
      )}
    </>
  );
}

const is =
  (kind: Upload["progress"]["kind"]) =>
  ({ progress }: Upload) =>
    progress.kind === kind;
const isNew = ({ progress }: Upload) => progress.kind === "done" && !progress.already_there;

function summary(going: boolean, all: Upload[]): string {
  const left = all.filter(is("waiting")).length;
  if (going) return `Uploading ${Math.max(all.length - left, 1)} of ${all.length}`;
  if (left > 0) return `Stopped, with ${counted(left, "song")} to go`;
  const lost = all.filter(is("failed")).length;
  if (lost > 0) return `${lost} of ${all.length} couldn't be uploaded`;
  const fresh = all.filter(isNew).length;
  return fresh > 0 ? `${counted(fresh, "song")} uploaded` : "Already in your library";
}

function Answer({ going, all }: { going: boolean; all: Upload[] }) {
  const { uploads: server } = useServer();
  const [act, words] = going
    ? [server.stop, "Stop"]
    : all.some(is("waiting"))
      ? [server.again, "Go on"]
      : all.some(is("failed"))
        ? [server.again, "Try again"]
        : [null, ""];
  if (!act) return null;
  return (
    <div className="flex shrink-0 justify-end border-t border-line p-2">
      <TextButton onClick={() => void act()}>{words}</TextButton>
    </div>
  );
}

function Row({ upload: { name, progress } }: { upload: Upload }) {
  return (
    <li className="upload">
      <span className="flex items-baseline gap-3">
        <span className="min-w-0 flex-1 truncate" title={name}>
          {name}
        </span>
        <State progress={progress} />
      </span>
      {progress.kind === "sending" && (
        <span
          role="progressbar"
          aria-label={name}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress.percent}
          className="upload-line"
        >
          <span style={{ width: `${progress.percent}%` }} />
        </span>
      )}
      {progress.kind === "failed" && <span className="text-[13px] text-danger">{wordsFor(progress.error)}</span>}
    </li>
  );
}

function State({ progress }: Pick<Upload, "progress">) {
  const words = {
    waiting: () => "Waiting",
    // Storage has it all, and the server is filing it.
    sending: () =>
      progress.kind === "sending" && progress.percent < 100 ? `${progress.percent}%` : "Adding to your library",
    done: () => (isNew({ id: 0, name: "", progress }) ? "Uploaded" : "Already in your library"),
    failed: () => "",
  }[progress.kind]();
  return words && <span className="shrink-0 text-[13px] text-muted tabular-nums">{words}</span>;
}

// Once they are through, every list with music is read again: once for them all, since a big folder
// would otherwise ask for the whole library with each song.
function useNewSongs(going: boolean, count: number) {
  const client = useQueryClient();
  const known = useRef(0);
  useEffect(() => {
    if (going) return;
    if (count > known.current)
      void client.invalidateQueries({ predicate: ({ queryKey }) => !WITHOUT_MUSIC.includes(queryKey[0]) });
    known.current = count;
  }, [client, going, count]);
}
