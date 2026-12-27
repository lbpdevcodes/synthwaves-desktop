// The only file that talks to Tauri.
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { Server, UploadNews } from "./server";

function hear<T>(event: string, ear: (news: T) => void): () => void {
  const listening = listen<T>(event, ({ payload }) => ear(payload));
  return () => void listening.then((stop) => stop());
}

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
  onMenu: (ear) => hear("menu", ear),
  uploads: {
    choose: (what) => invoke("choose_uploads", { what }),
    again: () => invoke("upload_again"),
    stop: () => invoke("stop_uploads"),
    clear: () => invoke("clear_uploads"),
    all: () => invoke("uploads"),
    hear: (ear) => {
      const deaf = [
        hear<UploadNews>("uploads", ear.changed),
        hear("dropping", ear.dropping),
        hear("no_music", ear.nothing),
      ];
      return () => deaf.forEach((stop) => stop());
    },
  },
};
