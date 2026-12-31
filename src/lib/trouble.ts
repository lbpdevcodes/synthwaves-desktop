import { THIS_DEVICE } from "../words";

const WORDS: Record<string, string> = {
  not_an_address: "That isn't an address the app can use. Type one like music.example.com.",
  not_a_server: "There's no synthwaves server at that address. Check it, then try again.",
  wrong_password: "That email address and password don't match. Try again.",
  too_many_tries: "Too many tries. Wait three minutes, then try again.",
  signed_out: "Your sign-in has ended. Sign in again.",
  offline: "Can't reach your server. Check its address and your connection, then try again.",
  not_found: "This isn't in your library any more, or its file is missing.",
  password_store: "Your computer's password store refused. Unlock it, then try again.",
  no_room: `This couldn't be kept on ${THIS_DEVICE}. Check that its disk has room, then try again.`,
  file_gone: "This file isn't where it was. Choose it again.",
  file_locked: "Your computer won't let the app read this file.",
  not_music: "This isn't music this app can read. It takes MP3, FLAC, M4A, AAC, OGG, Opus and WAV.",
  changed: "This playlist was changed somewhere else, so nothing was done. Here it is as it is now.",
  update_failed: "The update couldn't be installed. Try again, or download the newest version from GitHub.",
  update_needs_moving: "Move synthwaves.fm to your Applications folder and open it there, then update.",
  unplayable: "This can't be played here. Try again, or play something else.",
};

const kindOf = (error: unknown): string =>
  typeof error === "object" && error !== null && "kind" in error ? String(error.kind) : "";

export const isNotFound = (error: unknown): boolean => kindOf(error) === "not_found";
export const isOffline = (error: unknown): boolean => kindOf(error) === "offline";
export const isSignedOut = (error: unknown): boolean => kindOf(error) === "signed_out";

// An edit it turned down, in the server's own words if it gave any.
const turnedDown = (error: unknown): string | null => {
  if (kindOf(error) === "invalid") return `${(error as { why: string }).why.replace(/\.$/, "")}.`;
  const refused = kindOf(error) === "refused" && (error as { status: number }).status === 422;
  return refused ? "Your server turned this down. Check what you typed, the names above all." : null;
};

// What went wrong, in words that say what to do about it.
export const wordsFor = (error: unknown): string =>
  turnedDown(error) ?? WORDS[kindOf(error)] ?? "Your server had a problem. Try again in a minute.";
