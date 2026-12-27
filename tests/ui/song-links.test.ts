import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { songLinks } from "../../src/player/song-links";

let made: Blob[] = [];
const revoked = vi.fn();
beforeEach(() => {
  made = [];
  revoked.mockReset();
  URL.createObjectURL = (blob) => `blob:${made.push(blob as Blob)}`;
  URL.revokeObjectURL = revoked;
});
afterEach(() => vi.restoreAllMocks());

// As src-tauri/src/downloads.rs sends it: the sound, its type, and the type's length.
const parcel = (sound: number[], type: string) =>
  new Uint8Array([...sound, ...new TextEncoder().encode(type), type.length]).buffer;
const stream = vi.fn(async (id: number) => `https://storage/${id}`);

it("a downloaded song plays from this computer, as the type it is", async () => {
  stream.mockClear();
  const linkFor = songLinks(async () => parcel([1, 2, 3], "audio/mp4"), stream);
  expect(await linkFor(5)).toBe("blob:1");
  expect(made[0]!.type).toBe("audio/mp4");
  expect(made[0]!.size).toBe(3);
  expect(stream).not.toHaveBeenCalled();
});

it("any other plays from the server", async () => {
  const linkFor = songLinks(() => Promise.reject({ kind: "file_gone" }), stream);
  expect(await linkFor(5)).toBe("https://storage/5");
});

it("lets go of a song once the next has come", async () => {
  const kept = vi.fn(async () => parcel([1], "audio/mpeg"));
  const linkFor = songLinks(kept, stream);
  await linkFor(5);
  expect(revoked).not.toHaveBeenCalled();
  await linkFor(6);
  expect(revoked.mock.calls).toEqual([["blob:1"]]);
  kept.mockRejectedValueOnce({ kind: "file_gone" });
  await linkFor(7);
  expect(revoked.mock.calls).toEqual([["blob:1"], ["blob:2"]]);
});

it("one that comes after a later one takes nothing from it", async () => {
  let come: (bytes: ArrayBuffer) => void = () => undefined;
  const slow = new Promise<ArrayBuffer>((resolve) => (come = resolve));
  const linkFor = songLinks((id) => (id === 5 ? slow : Promise.resolve(parcel([1], "audio/mpeg"))), stream);
  const first = linkFor(5);
  expect(await linkFor(6)).toBe("blob:1");
  come(parcel([1], "audio/mpeg"));
  await first;
  expect(made).toHaveLength(1);
  expect(revoked).not.toHaveBeenCalled();
});
