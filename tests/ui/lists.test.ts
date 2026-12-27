import { describe, expect, it } from "vitest";
import { findByLetters } from "../../src/lists/letters";
import { all, clamped, extendTo, only, toggled } from "../../src/lists/selection";
import { nextSort, sorted } from "../../src/lists/sorting";
import { matches } from "../../src/lists/matches";
import { addLast, addNext, playFrom, toggleShuffle, type ListedTrack } from "../../src/player/queue";

const song = (id: number, title: string, duration: number | null = 60): ListedTrack => ({
  id,
  title,
  artist: `Artist ${id}`,
  artist_id: id,
  album: "Tape",
  album_id: 1,
  cover_id: null,
  duration,
  gain_db: null,
  has_audio: true,
});
const titles = (songs: { title: string }[]) => songs.map(({ title }) => title);

describe("sorting", () => {
  const songs = [song(1, "Track 10"), song(2, "élan"), song(3, "Track 2"), song(4, "Zebra", null), song(5, "Echo")];

  it("puts names in the order a person would, whatever their case, accents and numbers", () => {
    expect(titles(sorted(songs, { by: "title", down: false }))).toEqual([
      "Echo",
      "élan",
      "Track 2",
      "Track 10",
      "Zebra",
    ]);
  });
  it("keeps the list's own order where two are the same, going down too", () => {
    expect(titles(sorted(songs, { by: "album", down: true }))).toEqual(titles(songs));
  });
  it("leaves a song of unknown length last, either way", () => {
    const two = [song(1, "None", null), song(2, "Long", 90), song(3, "Short", 30)];
    expect(titles(sorted(two, { by: "duration", down: false }))).toEqual(["Short", "Long", "None"]);
    expect(titles(sorted(two, { by: "duration", down: true }))).toEqual(["Long", "Short", "None"]);
  });
  it("goes up, then down, then back to the list's own order", () => {
    const up = nextSort(null, "title");
    const down = nextSort(up, "title");
    expect([up, down, nextSort(down, "title")]).toEqual([
      { by: "title", down: false },
      { by: "title", down: true },
      null,
    ]);
    expect(nextSort(down, "artist")).toEqual({ by: "artist", down: false });
  });
});

describe("choosing rows", () => {
  const rows = (selection: { rows: ReadonlySet<number> }) => [...selection.rows].sort((a, b) => a - b);

  it("reaches from where the choice began, and shrinks again", () => {
    const wide = extendTo(only(2), 5);
    expect(rows(wide)).toEqual([2, 3, 4, 5]);
    expect(rows(extendTo(wide, 3))).toEqual([2, 3]);
    expect(rows(extendTo(wide, 0))).toEqual([0, 1, 2]);
  });
  it("adds and takes away one row", () => {
    const both = toggled(only(1), 4);
    expect(rows(both)).toEqual([1, 4]);
    expect(both.at).toBe(4);
    expect(rows(toggled(both, 1))).toEqual([4]);
  });
  it("chooses all, and nothing in an empty list", () => {
    expect(rows(all(only(1), 3))).toEqual([0, 1, 2]);
    expect(rows(all(only(0), 0))).toEqual([]);
  });
  it("forgets rows that a shorter list no longer has", () => {
    const kept = clamped(extendTo(only(1), 6), 3);
    expect(rows(kept)).toEqual([1, 2]);
    expect(kept.at).toBe(2);
  });
});

describe("finding by letters", () => {
  const names = ["Apple", "Banana", "The Beatles", "Bernard", "Émile", "Echo"];

  it("goes to the next name that starts so, and round again", () => {
    expect(findByLetters(names, "b", 0)).toBe(1);
    expect(findByLetters(names, "b", 1)).toBe(3);
    expect(findByLetters(names, "b", 3)).toBe(1);
  });
  it("stays where it is while more letters still fit", () => {
    expect(findByLetters(names, "be", 3)).toBe(3);
  });
  it("takes no notice of accents or case, and says when there is none", () => {
    expect(findByLetters(names, "EM", 0)).toBe(4);
    expect(findByLetters(names, "x", 0)).toBeNull();
  });
});

describe("matching what is typed to go to", () => {
  it("wants every word, each at the start of one, and the closest first", () => {
    const names = ["Night driving", "Driving at night", "Midnight", "Nightcall"];
    expect(matches(names, "ni dr", (name) => name)).toEqual(["Night driving", "Driving at night"]);
    expect(matches(names, "night", (name) => name)).toEqual(["Night driving", "Nightcall", "Driving at night"]);
    expect(matches(names, " ", (name) => name)).toEqual([]);
  });
});

describe("adding to the queue", () => {
  const queue = playFrom([song(1, "One"), song(2, "Two"), song(3, "Three")], 1)!;

  it("puts songs right after the one playing, or at the end", () => {
    expect(titles(addNext(queue, [song(8, "New"), song(9, "Newer")]).tracks)).toEqual([
      "One",
      "Two",
      "New",
      "Newer",
      "Three",
    ]);
    expect(titles(addLast(queue, [song(8, "New")]).tracks)).toEqual(["One", "Two", "Three", "New"]);
  });
  it("keeps the song playing, and what was added when shuffle is turned off", () => {
    const mixed = addNext(
      toggleShuffle(queue, () => 0),
      [song(8, "New")],
    );
    expect(mixed.tracks[mixed.index]!.title).toBe("Two");
    expect(mixed.tracks[mixed.index + 1]!.title).toBe("New");
    expect(titles(toggleShuffle(mixed).tracks)).toEqual(["One", "Two", "New", "Three"]);
  });
  it("leaves out a song with no file", () => {
    expect(addLast(queue, [{ ...song(8, "New"), has_audio: false }]).tracks).toHaveLength(3);
  });
});
