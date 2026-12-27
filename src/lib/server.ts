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
  // Hears the menu bar's items by id, until the function it gives back is called.
  onMenu(hear: (item: string) => void): () => void;
}
