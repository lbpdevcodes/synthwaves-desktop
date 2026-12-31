import { isHandheld } from "./lib/platform";
import type { ListedTrack } from "./player/queue";

const NUMBER = new Intl.NumberFormat("en-US");

// "1 song", "1,392 songs".
export const counted = (count: number, one: string, many = `${one}s`): string =>
  `${NUMBER.format(count)} ${count === 1 ? one : many}`;

// "48 min", or "7 hr 5 min".
export function length(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  return minutes >= 60 ? `${Math.floor(minutes / 60)} hr ${minutes % 60} min` : `${minutes} min`;
}

export const songsAndLength = (songs: ListedTrack[]): string =>
  `${counted(songs.length, "song")}, ${length(songs.reduce((total, song) => total + (song.duration ?? 0), 0))}`;

// "340 MB", "1.2 GB": what files take, as the system counts it.
export const room = (bytes: number): string =>
  bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${NUMBER.format(Math.max(1, Math.round(bytes / 1e6)))} MB`;

export const THIS_DEVICE = isHandheld
  ? /iPhone/.test(navigator.userAgent)
    ? "this iPhone"
    : "this iPad"
  : "this computer";

// What opens a thing's menu.
export const MENU_PRESS = isHandheld ? "Hold" : "Right-click";
