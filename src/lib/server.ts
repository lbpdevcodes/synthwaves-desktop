import type { ListedTrack } from "../player/queue";

// What the page needs from outside it. src/lib/tauri.ts is the real one, and scenes/fake.ts a pretend one
// for tests and for looking at screens.
export interface Server {
  // The address of the server the person is signed in to, or null.
  signedIn(): Promise<string | null>;
  // Takes the server's address as it was typed, and gives it back in full.
  signIn(server: string, email: string, password: string): Promise<string>;
  signOut(): Promise<void>;
  read<T>(path: string): Promise<T>;
  // Gives back what the server says of the change, or null.
  change(method: "PUT" | "POST" | "DELETE", path: string, body?: unknown): Promise<unknown>;
  setCover(album: number, picture: Blob): Promise<unknown>;
  // A link to the file, which works for a while.
  stream(kind: "song" | "video", id: number): Promise<string>;
  subtitles(video: number, id: number): Promise<string>;
  cover(id: number): string;
  isFullScreen(): Promise<boolean>;
  setFullScreen(on: boolean): Promise<void>;
  // Fetches a newer version of the app, if there is one, and says which.
  update(): Promise<string | null>;
  // Puts it in and opens the app again.
  restartToUpdate(): Promise<void>;
  // Hears the menu bar's items by id, until the function it gives back is called.
  onMenu(hear: (item: string) => void): () => void;
  uploads: UploadServer;
  downloads: DownloadServer;
}

export type UploadProgress =
  | { kind: "waiting" }
  | { kind: "sending"; percent: number }
  | { kind: "done"; already_there: boolean }
  | { kind: "failed"; error: unknown };
export interface Upload {
  id: number;
  name: string;
  progress: UploadProgress;
}
// Whether files are on their way, and each one that changed.
export interface UploadNews {
  going: boolean;
  uploads: Upload[];
}
export interface HearsUploads {
  changed(news: UploadNews): void;
  // Files are held over the window.
  dropping(over: boolean): void;
  // What was chosen or dropped has no music in it.
  nothing(): void;
}
// Music on its way in. The files are chosen and read outside the page, which knows them by name.
export interface UploadServer {
  choose(what: "files" | "folders"): Promise<void>;
  // Sends what failed or was stopped.
  again(): Promise<void>;
  stop(): Promise<void>;
  // Forgets them all, those still waiting too.
  clear(): Promise<void>;
  all(): Promise<Upload[]>;
  // Until the function it gives back is called.
  hear(ear: HearsUploads): () => void;
}

export type Keeping =
  | { kind: "waiting" }
  | { kind: "coming"; percent: number }
  | { kind: "kept"; size: number }
  | { kind: "failed"; error: unknown };
export interface Download {
  song: ListedTrack;
  keeping: Keeping;
}
// Whether songs are on their way, each one that changed, and the ids of those no longer here.
export interface DownloadNews {
  going: boolean;
  downloads: Download[];
  gone: number[];
}
// Songs kept on this computer. `stream` plays them from there.
export interface DownloadServer {
  all(): Promise<Download[]>;
  add(songs: ListedTrack[]): Promise<void>;
  // Fetches what failed or was stopped.
  again(): Promise<void>;
  stop(): Promise<void>;
  remove(ids: number[]): Promise<void>;
  // Songs that have other names now.
  revise(songs: ListedTrack[]): Promise<void>;
  // Until the function it gives back is called.
  hear(ear: (news: DownloadNews) => void): () => void;
}
