// The only file that talks to Tauri.
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { Server } from "./server";

// The server signed in to. A cover's address names it, since the web view keeps covers by address.
let home = "";
const at = (server: string) => (home = server);

export const tauri: Server = {
  signedIn: async () => {
    const server = await invoke<string | null>("signed_in");
    return server === null ? null : at(server);
  },
  signIn: async (server, email, password) => at(await invoke<string>("sign_in", { server, email, password })),
  signOut: () => invoke("sign_out"),
  read: (path) => invoke("read", { path }),
  change: (method, path, body) => invoke("change", { method, path, body }),
  // The bytes go as they are, so what they are for goes beside them.
  setCover: async (album, picture) =>
    invoke("set_cover", await picture.arrayBuffer(), { headers: { album: String(album) } }),
  stream: (kind, id) => invoke("stream", { kind, id }),
  subtitles: (video, id) => invoke("subtitles", { video, id }),
  cover: (id) => `${convertFileSrc(String(id), "cover")}?of=${encodeURIComponent(home)}`,
  isFullScreen: () => getCurrentWindow().isFullscreen(),
  setFullScreen: (on) => getCurrentWindow().setFullscreen(on),
  onMenu: (hear) => {
    const listening = listen<string>("menu", ({ payload }) => hear(payload));
    return () => void listening.then((stop) => stop());
  },
};
