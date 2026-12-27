import { describe, expect, it, vi } from "vitest";
import { Deck, type Sound } from "../../src/player/deck";

class FakeSound implements Sound {
  src = "";
  currentTime = 0;
  volume = 1;
  paused = true;
  play = vi.fn(async () => void (this.paused = false));
  pause = vi.fn(() => void (this.paused = true));
}

// Links that arrive when the test says so.
function setUp() {
  const sound = new FakeSound();
  const waiting: { id: number; arrive(link: string): void; fail(error: unknown): void }[] = [];
  const linkFor = (id: number) => new Promise<string>((arrive, fail) => void waiting.push({ id, arrive, fail }));
  const trouble = vi.fn();
  const deck = new Deck(sound, linkFor, trouble);
  const answer = async (index: number, link: string) => {
    waiting[index]!.arrive(link);
    await Promise.resolve();
    await Promise.resolve();
  };
  return { sound, waiting, trouble, deck, answer };
}

const song = (id: number) => ({ id, gain_db: null });

describe("the deck", () => {
  it("plays a song from the link it is given", async () => {
    const { deck, sound, waiting, answer } = setUp();
    deck.load(song(5), true);
    expect(waiting.map(({ id }) => id)).toEqual([5]);
    await answer(0, "https://storage/5");
    expect(sound.src).toBe("https://storage/5");
    expect(sound.paused).toBe(false);
  });

  it("falls silent when its song is taken out, and has nothing to go on with", async () => {
    const { deck, sound, waiting, answer } = setUp();
    deck.load(song(5), true);
    await answer(0, "https://storage/5");
    deck.unload();
    expect([sound.paused, deck.wanted, deck.live]).toEqual([true, false, false]);
    deck.resume();
    expect([deck.wanted, waiting.length]).toEqual([false, 1]);
  });

  it("asks for nothing until a song loaded paused is played", async () => {
    const { deck, sound, waiting, answer } = setUp();
    deck.load(song(5), false);
    expect(waiting).toHaveLength(0);
    deck.resume();
    await answer(0, "https://storage/5");
    expect(sound.paused).toBe(false);
  });

  it("never plays a skipped song whose link came late", async () => {
    const { deck, sound, answer } = setUp();
    deck.load(song(5), true);
    deck.load(song(6), true);
    await answer(1, "https://storage/6");
    await answer(0, "https://storage/5");
    expect(sound.src).toBe("https://storage/6");
  });

  it("silences the old song while the next one's link is coming", async () => {
    const { deck, sound, answer } = setUp();
    deck.load(song(5), true);
    await answer(0, "https://storage/5");
    deck.load(song(6), true);
    expect(sound.paused).toBe(true);
  });

  it("stays paused when paused before the link came, and then resumes without asking again", async () => {
    const { deck, sound, waiting, answer } = setUp();
    deck.load(song(5), true);
    deck.pause();
    await answer(0, "https://storage/5");
    expect(sound.play).not.toHaveBeenCalled();
    deck.resume();
    expect(sound.paused).toBe(false);
    expect(waiting).toHaveLength(1);
  });

  it("doesn't bring the old song back when played again before the next one's link came", async () => {
    const { deck, sound, waiting, answer } = setUp();
    deck.load(song(5), true);
    await answer(0, "https://storage/5");
    deck.load(song(6), true);
    deck.pause();
    deck.resume();
    expect(sound.paused).toBe(true);
    await answer(1, "https://storage/6");
    expect(sound.paused).toBe(false);
    expect(waiting).toHaveLength(2);
  });

  it("asks for a fresh link once when one runs out, and goes on from where it was", async () => {
    const { deck, sound, waiting, trouble, answer } = setUp();
    deck.load(song(5), true);
    await answer(0, "https://storage/old");
    sound.currentTime = 81;
    deck.failed();
    await answer(1, "https://storage/new");
    expect(sound.src).toBe("https://storage/new#t=81");
    expect(trouble).not.toHaveBeenCalled();
    deck.failed();
    expect(waiting).toHaveLength(2);
    expect(trouble).toHaveBeenCalledOnce();
  });

  it("asks again each time a link runs out, as a long mix outlives several", async () => {
    const { deck, sound, waiting, trouble, answer } = setUp();
    deck.load(song(5), true);
    await answer(0, "https://storage/a");
    sound.currentTime = 81;
    deck.failed();
    await answer(1, "https://storage/b");
    sound.currentTime = 1200;
    deck.failed();
    expect(waiting).toHaveLength(3);
    expect(trouble).not.toHaveBeenCalled();
  });

  it("goes on from where it gave up when played again", async () => {
    const { deck, sound, waiting, answer } = setUp();
    deck.load(song(5), true);
    await answer(0, "https://storage/a");
    sound.currentTime = 81;
    deck.failed();
    waiting[1]!.fail({ kind: "offline" });
    await vi.waitFor(() => expect(deck.wanted).toBe(false));
    deck.resume();
    await answer(2, "https://storage/b");
    expect(sound.src).toBe("https://storage/b#t=81");
  });

  it("takes no notice of the old song's trouble while the next one's link is coming", async () => {
    const { deck, waiting, trouble, answer } = setUp();
    deck.load(song(5), true);
    await answer(0, "https://storage/5");
    deck.load(song(6), true);
    expect(deck.live).toBe(false);
    deck.failed();
    expect(waiting).toHaveLength(2);
    expect(trouble).not.toHaveBeenCalled();
  });

  it("knows a pause the system made from its own between songs", async () => {
    const { deck, sound, answer } = setUp();
    deck.load(song(5), true);
    await answer(0, "https://storage/5");
    expect(deck.live).toBe(true);
    sound.pause();
    deck.paused();
    expect(deck.wanted).toBe(false);
    deck.load(song(6), true);
    deck.paused();
    expect(deck.wanted).toBe(true);
  });

  it("says so when there is no link to be had", async () => {
    const { deck, waiting, trouble } = setUp();
    deck.load(song(5), true);
    waiting[0]!.fail({ kind: "not_found" });
    await vi.waitFor(() => expect(trouble).toHaveBeenCalledWith({ kind: "not_found" }));
  });

  it("asks again when a song that had no link is played again", async () => {
    const { deck, waiting, trouble } = setUp();
    deck.load(song(5), true);
    waiting[0]!.fail({ kind: "offline" });
    await vi.waitFor(() => expect(trouble).toHaveBeenCalled());
    deck.resume();
    expect(waiting).toHaveLength(2);
  });

  it("moves along the song, or starts there when it isn't open yet", async () => {
    const { deck, sound, answer } = setUp();
    deck.load(song(5), false);
    deck.seek(40);
    deck.resume();
    await answer(0, "https://storage/5");
    expect(sound.src).toBe("https://storage/5#t=40");
    deck.seek(12);
    expect(sound.currentTime).toBe(12);
  });

  it("turns a loud song down, on top of the listener's own volume", () => {
    const { deck, sound } = setUp();
    deck.setVolume(0.5);
    deck.load({ id: 5, gain_db: -20 }, false);
    expect(sound.volume).toBeCloseTo(0.05);
    deck.setVolume(1);
    expect(sound.volume).toBeCloseTo(0.1);
  });
});
