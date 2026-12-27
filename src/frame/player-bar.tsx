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
import { clock } from "../player/clock";
import { usePlaybackTime } from "../player/playback-time";
import { usePlayer } from "../player/player";
import type { QueueTrack } from "../player/queue";

const REPEAT_WORDS = { off: "off", all: "all", one: "one song" };

// Its top edge is the horizon: the song's line across the whole window, with a small sun setting along it.
export function PlayerBar({
  queueShown,
  onQueue,
  onNowPlaying,
}: {
  queueShown: boolean;
  onQueue(): void;
  onNowPlaying(): void;
}) {
  const player = usePlayer();
  const { track, queue, playing, repeat, hasNext } = player;
  if (!track) return null;
  return (
    <footer aria-label="Player" className="relative shrink-0 bg-surface">
      <Horizon />
      <div className="grid h-18 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-4 px-4">
        <Song track={track} onNowPlaying={onNowPlaying} />
        <div className="flex items-center gap-1">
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
          <IconButton
            label={playing ? "Pause" : "Play"}
            action="toggle"
            onClick={player.toggle}
            className="play-button"
          >
            {playing ? <PauseIcon /> : <PlayIcon />}
          </IconButton>
          <IconButton label="Next" action="next" disabled={!hasNext} onClick={player.next}>
            <NextIcon />
          </IconButton>
          <IconButton label={`Repeat: ${REPEAT_WORDS[repeat]}`} on={repeat !== "off"} onClick={player.cycleRepeat}>
            {repeat === "one" ? <RepeatOneIcon /> : <RepeatIcon />}
          </IconButton>
        </div>
        <div className="flex items-center justify-end gap-1">
          <Times />
          <Volume />
          <AirPlayButton airPlay={player.airPlay} />
          <IconButton label="Queue" action="queue" tip="left" on={queueShown} onClick={onQueue}>
            <QueueIcon />
          </IconButton>
        </div>
      </div>
    </footer>
  );
}

function Song({ track, onNowPlaying }: { track: QueueTrack; onNowPlaying(): void }) {
  const { trouble } = usePlayer();
  const { favorite, toggle } = useFavorite(track.id);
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
          <p role="alert" className="truncate text-danger" title={wordsFor(trouble)}>
            {wordsFor(trouble)}
          </p>
        )}
      </div>
      <IconButton label={favorite ? "Remove from Favorites" : "Add to Favorites"} on={favorite} onClick={toggle}>
        {favorite ? <HeartIcon /> : <HeartOutlineIcon />}
      </IconButton>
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
