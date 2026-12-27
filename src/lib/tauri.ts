// The only file that talks to Tauri.
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { Server } from "./server";

export const tauri: Server = {
  signedIn: () => invoke("signed_in"),
  signIn: (email, password) => invoke("sign_in", { email, password }),
  signOut: () => invoke("sign_out"),
  read: (path) => invoke("read", { path }),
  change: (method, path, body) => invoke("change", { method, path, body }),
  // The bytes go as they are, so what they are for goes beside them.
  setCover: async (album, picture) =>
    invoke("set_cover", await picture.arrayBuffer(), { headers: { album: String(album) } }),
  stream: (kind, id) => invoke("stream", { kind, id }),
  subtitles: (video, id) => invoke("subtitles", { video, id }),
  cover: (id) => convertFileSrc(String(id), "cover"),
  isFullScreen: () => getCurrentWindow().isFullscreen(),
  setFullScreen: (on) => getCurrentWindow().setFullscreen(on),
  update: () => invoke("update"),
  restartToUpdate: () => invoke("restart_to_update"),
  onMenu: (hear) => {
    const listening = listen<string>("menu", ({ payload }) => hear(payload));
    return () => void listening.then((stop) => stop());
  },
};
