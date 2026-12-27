import type { AirPlay } from "../player/airplay";
import { IconButton } from "./buttons";
import { AirPlayIcon } from "./icons";

// There only while there is something to play to.
export function AirPlayButton({ airPlay }: { airPlay: AirPlay }) {
  if (!airPlay.offered) return null;
  return (
    <IconButton label={airPlay.on ? "AirPlay: on" : "AirPlay"} on={airPlay.on} onClick={airPlay.choose}>
      <AirPlayIcon />
    </IconButton>
  );
}
