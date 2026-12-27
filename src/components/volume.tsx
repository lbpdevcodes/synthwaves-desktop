import type { CSSProperties } from "react";
import { usePlayer } from "../player/player";
import { IconButton } from "./buttons";
import { MutedIcon, VolumeIcon } from "./icons";

// One volume, for songs and videos.
export function Volume() {
  const { volume, muted, setVolume, toggleMute } = usePlayer();
  const silent = muted || volume === 0;
  return (
    <>
      <IconButton label={muted ? "Unmute" : "Mute"} onClick={toggleMute}>
        {silent ? <MutedIcon /> : <VolumeIcon />}
      </IconButton>
      <input
        type="range"
        aria-label="Volume"
        aria-valuetext={`${Math.round(volume * 100)}%`}
        min={0}
        max={1}
        step={0.01}
        value={volume}
        onChange={(event) => setVolume(Number(event.target.value))}
        className="volume"
        style={{ "--at": muted ? 0 : volume } as CSSProperties}
      />
    </>
  );
}
