import { forgetQueue } from "../player/queue";

const LAST_SERVER = "synthwaves.server";

// The server last signed in to on this computer, to offer the next time.
export const lastServer = (): string => localStorage.getItem(LAST_SERVER) ?? "";

export const keepServer = (server: string) => localStorage.setItem(LAST_SERVER, server);

// Songs and playlists go by numbers, which mean others on another server. So the queue, the pins and the
// page that was open stay behind.
export function moveTo(server: string) {
  if (server !== lastServer()) {
    forgetQueue(localStorage);
    localStorage.removeItem("synthwaves.pins");
    window.location.hash = "";
  }
  keepServer(server);
}
