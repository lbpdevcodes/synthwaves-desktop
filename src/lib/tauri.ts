// The only file that talks to Tauri.
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { songLinks } from "../player/song-links";
import type { DownloadNews, Server, UploadNews } from "./server";

function hear<T>(event: string, ear: (news: T) => void): () => void {
  const listening = listen<T>(event, ({ payload }) => ear(payload));
  return () => void listening.then((stop) => stop());
}

// The server signed in to. A cover's address names it, since the web view keeps covers by address.
let home = "";
const at = (server: string) => (home = server);

const songLink = songLinks(
  (id) => invoke<ArrayBuffer>("downloaded", { id }),
  (id) => invoke<string>("stream", { kind: "song", id }),
);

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
  stream: (kind, id) => (kind === "song" ? songLink(id) : invoke("stream", { kind, id })),
  subtitles: (video, id) => invoke("subtitles", { video, id }),
  cover: (id) => `${convertFileSrc(String(id), "cover")}?of=${encodeURIComponent(home)}`,
  isFullScreen: () => getCurrentWindow().isFullscreen(),
  setFullScreen: (on) => getCurrentWindow().setFullscreen(on),
  update: () => invoke("update"),
  restartToUpdate: () => invoke("restart_to_update"),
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
  downloads: {
    all: () => invoke("downloads"),
    add: (songs) => invoke("download", { songs }),
    again: () => invoke("download_again"),
    stop: () => invoke("stop_downloads"),
    remove: (ids) => invoke("remove_downloads", { ids }),
    revise: (songs) => invoke("revise_downloads", { songs }),
    hear: (ear) => hear<DownloadNews>("downloads", ear),
  },
};
