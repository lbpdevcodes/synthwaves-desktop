import type { ReactNode } from "react";
import { Link } from "react-router";
import { AirPlayButton } from "../components/airplay-button";
import { IconButton } from "../components/buttons";
import { Cover } from "../components/cover";
import {
  HeartIcon,
  HeartOutlineIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PreviousIcon,
  QueueIcon,
  RepeatIcon,
  RepeatOneIcon,
  ShuffleIcon,
} from "../components/icons";
import { SeekLine } from "../components/seek-line";
import { Volume } from "../components/volume";
import { useFavorite } from "../favorites";
import { wordsFor } from "../lib/trouble";
import { useTouch, useUpright } from "../lib/window";
import { clock } from "../player/clock";
import { usePlaybackTime } from "../player/playback-time";
import { usePlayer } from "../player/player";
import type { QueueTrack } from "../player/queue";

const REPEAT_WORDS = { off: "off", all: "all", one: "one song" };

// Its top edge is the horizon: the song's line across the whole window, with a small sun setting along it.
export function PlayerBar({
  whole,
  queueShown,
  onQueue,
  onNowPlaying,
}: {
  // Or only the song, and what stops it: a phone shows the rest under Now Playing.
  whole: boolean;
  queueShown: boolean;
  onQueue(): void;
  onNowPlaying(): void;
}) {
  const { track } = usePlayer();
  const upright = useUpright();
  if (!track) return null;
  const queue = (
    <IconButton label="Queue" action="queue" tip="left" on={queueShown} onClick={onQueue}>
      <QueueIcon />
    </IconButton>
  );
  return (
    <footer aria-label="Player" className={`player ${whole ? "" : "player-small"}`}>
      <Horizon />
      {!whole ? (
        <SmallPlayer track={track} onNowPlaying={onNowPlaying} />
      ) : upright ? (
        <TallPlayer track={track} queue={queue} />
      ) : (
        <WidePlayer track={track} queue={queue} onNowPlaying={onNowPlaying} />
      )}
    </footer>
  );
}

function WidePlayer({ track, queue, onNowPlaying }: { track: QueueTrack; queue: ReactNode; onNowPlaying(): void }) {
  const touch = useTouch();
  const { airPlay } = usePlayer();
  return (
    <div className="grid h-18 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-4 px-4">
      <Song track={track} onNowPlaying={onNowPlaying} />
      <Transport />
      <div className="flex items-center justify-end gap-1">
        <Times />
        {/* A phone and an iPad have buttons of their own for it. */}
        {!touch && <Volume />}
        <AirPlayButton airPlay={airPlay} />
        {queue}
      </div>
    </div>
  );
}

// Over a phone's tabs. A press on the song opens the rest.
function SmallPlayer({ track, onNowPlaying }: { track: QueueTrack; onNowPlaying(): void }) {
  const { trouble, next, hasNext } = usePlayer();
  return (
    <div className="flex h-16 items-center gap-1 pr-2 pl-4 short:h-14">
      <button type="button" aria-label="Now Playing" onClick={onNowPlaying} className="small-song">
        <Cover id={track.cover_id} className="size-11 rounded-md" />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{track.title}</span>
          {trouble === null && <span className="block truncate text-muted">{track.artist}</span>}
          {trouble !== null && <Trouble trouble={trouble} />}
        </span>
      </button>
      <PlayButton />
      <IconButton label="Next" action="next" disabled={!hasNext} onClick={next}>
        <NextIcon />
      </IconButton>
    </div>
  );
}

// Under Now Playing on a phone held upright, which names the song.
function TallPlayer({ track, queue }: { track: QueueTrack; queue: ReactNode }) {
  const { airPlay, trouble } = usePlayer();
  const { current, duration } = usePlaybackTime();
  return (
    <div className="grid gap-3 px-6 pt-3 pb-4">
      <p className="flex justify-between text-[13px] text-muted tabular-nums">
        <span>{clock(current)}</span>
        <span>{clock(duration)}</span>
      </p>
      {trouble !== null && <Trouble trouble={trouble} />}
      <Transport className="justify-between" />
      <div className="flex items-center justify-between">
        <Favorite track={track} />
        <AirPlayButton airPlay={airPlay} />
        {queue}
      </div>
    </div>
  );
}

function Transport({ className = "" }: { className?: string }) {
  const player = usePlayer();
  const { queue, repeat, hasNext } = player;
  return (
    <div className={`flex items-center gap-1 ${className}`}>
      <IconButton
        label={queue?.unshuffled ? "Shuffle: on" : "Shuffle: off"}
        on={Boolean(queue?.unshuffled)}
        onClick={player.toggleShuffle}
      >
        <ShuffleIcon />
      </IconButton>
      <IconButton label="Previous" action="previous" onClick={player.previous}>
        <PreviousIcon />
      </IconButton>
      <PlayButton />
      <IconButton label="Next" action="next" disabled={!hasNext} onClick={player.next}>
        <NextIcon />
      </IconButton>
      <IconButton label={`Repeat: ${REPEAT_WORDS[repeat]}`} on={repeat !== "off"} onClick={player.cycleRepeat}>
        {repeat === "one" ? <RepeatOneIcon /> : <RepeatIcon />}
      </IconButton>
    </div>
  );
}

function PlayButton() {
  const { playing, toggle } = usePlayer();
  return (
    <IconButton label={playing ? "Pause" : "Play"} action="toggle" onClick={toggle} className="play-button">
      {playing ? <PauseIcon /> : <PlayIcon />}
    </IconButton>
  );
}

function Favorite({ track }: { track: QueueTrack }) {
  const { favorite, toggle } = useFavorite(track.id);
  return (
    <IconButton label={favorite ? "Remove from Favorites" : "Add to Favorites"} on={favorite} onClick={toggle}>
      {favorite ? <HeartIcon /> : <HeartOutlineIcon />}
    </IconButton>
  );
}

const Trouble = ({ trouble }: { trouble: unknown }) => (
  <span role="alert" className="block truncate text-danger" title={wordsFor(trouble)}>
    {wordsFor(trouble)}
  </span>
);

function Song({ track, onNowPlaying }: { track: QueueTrack; onNowPlaying(): void }) {
  const { trouble } = usePlayer();
  return (
    <div className="flex min-w-0 items-center gap-3">
      <button type="button" aria-label="Now Playing" onClick={onNowPlaying} className="shrink-0 rounded-md">
        <Cover id={track.cover_id} className="size-12 rounded-md" />
      </button>
      <div className="min-w-0">
        <Link
          to={`/albums/${track.album_id}`}
          state={{ song: track.id }}
          className="block truncate font-semibold hover:underline"
        >
          {track.title}
        </Link>
        {trouble === null ? (
          <Link to={`/artists/${track.artist_id}`} className="block truncate text-muted hover:text-ink hover:underline">
            {track.artist}
          </Link>
        ) : (
          <Trouble trouble={trouble} />
        )}
      </div>
      <Favorite track={track} />
    </div>
  );
}

function Horizon() {
  const { seek } = usePlayer();
  return <SeekLine time={usePlaybackTime()} onSeek={seek} className="bar-horizon" />;
}

function Times() {
  const { current, duration } = usePlaybackTime();
  // In a narrow window the buttons need the room.
  return (
    <span className="px-2 text-[13px] whitespace-nowrap text-muted tabular-nums max-[960px]:hidden">
      {clock(current)} / {clock(duration)}
    </span>
  );
}
