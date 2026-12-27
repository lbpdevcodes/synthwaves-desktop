// What the page needs from outside it. src/lib/tauri.ts is the real one, and scenes/fake.ts a pretend one
// for tests and for looking at screens.
export interface Server {
  signedIn(): Promise<boolean>;
  signIn(email: string, password: string): Promise<void>;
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
}
