import type { CSSProperties, KeyboardEvent } from "react";
import { clock } from "../player/clock";
import type { PlaybackTime } from "../player/playback-time";

const STEP = 5;

// How far it has played, with a small sun setting along it. The arrows move it when it has the focus.
export function SeekLine({
  time: { current, duration },
  onSeek,
  className = "",
}: {
  time: PlaybackTime;
  onSeek(seconds: number): void;
  className?: string;
}) {
  const at = Math.min(current, duration);
  const onKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowLeft: -STEP, ArrowRight: STEP }[event.key];
    if (!step || event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    onSeek(Math.min(duration, Math.max(0, at + step)));
  };
  return (
    <input
      type="range"
      aria-label="Seek"
      aria-valuetext={`${clock(at)} of ${clock(duration)}`}
      min={0}
      max={duration || 0}
      step="any"
      value={at}
      onChange={(event) => onSeek(Number(event.target.value))}
      onKeyDown={onKeyDown}
      className={`horizon ${className}`}
      style={{ "--at": duration ? at / duration : 0 } as CSSProperties}
    />
  );
}
