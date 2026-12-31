import { TextButton } from "../components/buttons";
import { Dialog } from "../components/dialog";
import { PlayIcon, ShuffleIcon } from "../components/icons";
import { Note, PageTitle } from "../components/page";
import { SongTable } from "../components/song-table";
import { useDownloads } from "../downloads";
import { useOverThePage } from "../editing/over-the-page";
import type { Download } from "../lib/server";
import { wordsFor } from "../lib/trouble";
import { usePlaySongs } from "../library";
import { counted, MENU_PRESS, room, songsAndLength, THIS_DEVICE } from "../words";

const idsOf = (downloads: Download[]) => downloads.map(({ song }) => song.id);

// The songs on this computer, which play with no connection.
export function DownloadsPage() {
  const { known, kept, left, failed } = useDownloads();
  return (
    <>
      <PageTitle>Downloads</PageTitle>
      {left.length + failed.length > 0 && <OnTheirWay />}
      {kept.length > 0 && <Here kept={kept} />}
      {known && kept.length + left.length + failed.length === 0 && (
        <Note>
          Songs you download play without a connection. {MENU_PRESS} a song, an album or a playlist to download it.
        </Note>
      )}
    </>
  );
}

function Here({ kept }: { kept: Download[] }) {
  const { remove } = useDownloads();
  const { open } = useOverThePage();
  const play = usePlaySongs();
  const songs = kept.map(({ song }) => song);
  const size = kept.reduce((total, { keeping }) => total + (keeping.kind === "kept" ? keeping.size : 0), 0);
  const askToRemove = () =>
    open((leave) => (
      <Dialog
        title={`Remove ${counted(kept.length, "download")}?`}
        action="Remove"
        onDone={async () => {
          await remove(idsOf(kept));
          leave();
        }}
        onLeave={leave}
      >
        <p className="text-muted">
          That frees {room(size)} on {THIS_DEVICE}. {kept.length === 1 ? "The song stays" : "The songs stay"} in your
          library.
        </p>
      </Dialog>
    ));
  return (
    <>
      <p className="text-muted">
        {songsAndLength(songs)}. {room(size)} on {THIS_DEVICE}.
      </p>
      <div className="flex flex-wrap items-center gap-2 pt-3 pb-5">
        <TextButton main onClick={() => play.inOrder(songs)}>
          <PlayIcon className="size-4" /> Play all
        </TextButton>
        <TextButton onClick={() => play.mixed(songs)}>
          <ShuffleIcon className="size-4" /> Shuffle
        </TextButton>
        <TextButton onClick={askToRemove}>Remove all…</TextButton>
      </div>
      <SongTable label="Downloads" songs={songs} marks={false} />
    </>
  );
}

// What isn't here yet, and what can be done about it.
function OnTheirWay() {
  const { going, left, failed, again, stop, remove } = useDownloads();
  const coming = left.find(({ keeping }) => keeping.kind === "coming");
  return (
    <section aria-label="On their way" className="on-their-way">
      <div className="flex items-center gap-2">
        <div className="mr-auto min-w-0">
          {left.length > 0 && (
            <p className="font-semibold">
              {going ? "Downloading" : "Stopped"}, with {counted(left.length, "song")} to go
            </p>
          )}
          {failed.length > 0 && (
            <p className="font-semibold text-danger">{counted(failed.length, "song")} couldn't be downloaded</p>
          )}
        </div>
        {going ? (
          <TextButton onClick={() => void stop()}>Stop</TextButton>
        ) : (
          <>
            <TextButton onClick={() => void again()}>{left.length ? "Go on" : "Try again"}</TextButton>
            <TextButton onClick={() => void remove(idsOf([...left, ...failed]))}>Cancel</TextButton>
          </>
        )}
      </div>
      {coming?.keeping.kind === "coming" && <Coming title={coming.song.title} percent={coming.keeping.percent} />}
      {failed.length > 0 && (
        <ul className="max-h-48 overflow-y-auto pt-2">
          {failed.map(({ song, keeping }) => (
            <li key={song.id} className="py-1">
              <span className="block truncate">{song.title}</span>
              <span className="text-[13px] text-muted">{keeping.kind === "failed" && wordsFor(keeping.error)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const Coming = ({ title, percent }: { title: string; percent: number }) => (
  <div className="pt-2">
    <p className="flex gap-3 pb-1 text-[13px] text-muted">
      <span className="min-w-0 flex-1 truncate">{title}</span>
      <span className="tabular-nums">{percent}%</span>
    </p>
    <span
      role="progressbar"
      aria-label={title}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className="upload-line block"
    >
      <span style={{ width: `${percent}%` }} />
    </span>
  </div>
);
