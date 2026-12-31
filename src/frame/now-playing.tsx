import { useEffect, type CSSProperties } from "react";
import { IconButton } from "../components/buttons";
import { Cover } from "../components/cover";
import { CloseIcon } from "../components/icons";
import { usePlaybackTime } from "../player/playback-time";
import { usePlayer } from "../player/player";

// The window above the player as a sky. The song's cover is a sun, and sets behind the player's own
// line as the song goes.
export function NowPlaying({ besideQueue, onClose }: { besideQueue: boolean; onClose(): void }) {
  const { track } = usePlayer();
  const { current, duration } = usePlaybackTime();
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => event.key === "Escape" && !event.defaultPrevented && onClose();
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);
  if (!track) return null;
  const set = duration ? Math.min(current / duration, 1) : 0;
  return (
    <section aria-label="Now Playing" className={`now-playing ${besideQueue ? "right-80 compact:right-0" : ""}`}>
      <header data-tauri-drag-region className="bar-top flex shrink-0 items-center justify-end px-4">
        <IconButton label="Close Now Playing" action="now_playing" tip="below-left" onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </header>
      <div className="shrink-0 px-16 pb-6 text-center compact:px-6">
        <p className="truncate font-display text-4xl/12 font-semibold">{track.title}</p>
        <p className="truncate text-lg text-muted">{track.artist}</p>
      </div>
      <div className="sky">
        <div className="sun" style={{ "--set": set } as CSSProperties}>
          <Cover id={track.cover_id} className="size-full" />
        </div>
      </div>
    </section>
  );
}
