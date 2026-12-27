import { volumeFor } from "./gain";

// What the deck needs of an <audio> element.
export interface Sound {
  src: string;
  currentTime: number;
  volume: number;
  readonly paused: boolean;
  play(): Promise<void>;
  pause(): void;
}

interface Song {
  id: number;
  gain_db: number | null;
}

// Seconds.
const SAME_PLACE = 5;

// Plays one song at a time. A song's link is signed and runs out after five minutes, so it is asked for
// only when the song is to be heard, and again when it has run out.
export class Deck {
  #sound: Sound;
  #linkFor: (id: number) => Promise<string>;
  #onTrouble: (error: unknown) => void;
  #song: Song | null = null;
  #volume = 1;
  // Whether the listener wants it playing, whatever the element says.
  #wanted = false;
  #link: "none" | "coming" | "here" = "none";
  // Where the song goes on from when its link comes.
  #place = 0;
  // Where it was when its link was last renewed. Failing again right there is no expired link.
  #renewedAt: number | null = null;
  // Counts the links asked for, so one that arrives late is known to be old.
  #asked = 0;

  constructor(sound: Sound, linkFor: (id: number) => Promise<string>, onTrouble: (error: unknown) => void) {
    this.#sound = sound;
    this.#linkFor = linkFor;
    this.#onTrouble = onTrouble;
  }

  load(song: Song, play: boolean): void {
    this.#sound.pause();
    this.#song = song;
    this.#link = "none";
    this.#place = 0;
    this.#renewedAt = null;
    this.#asked++;
    this.#wanted = play;
    this.#applyVolume();
    if (play) this.resume();
  }

  // Its song is gone, and there is no other.
  unload(): void {
    this.pause();
    this.#song = null;
    this.#link = "none";
    this.#asked++;
  }

  resume(): void {
    if (!this.#song) return;
    this.#wanted = true;
    if (this.#link === "here") this.#play();
    else if (this.#link === "none") void this.#open();
  }

  pause(): void {
    this.#wanted = false;
    this.#sound.pause();
  }

  get wanted(): boolean {
    return this.#wanted;
  }

  // Whether what the element says is about this song, not the one before it.
  get live(): boolean {
    return this.#link === "here";
  }

  // The element stopped. When the deck didn't stop it, the system did, and the listener meant it.
  paused(): void {
    if (this.live) this.#wanted = false;
  }

  // Before its link has come, the song will start there.
  seek(seconds: number): void {
    if (this.live) this.#sound.currentTime = seconds;
    else this.#place = seconds;
  }

  setVolume(volume: number): void {
    this.#volume = volume;
    this.#applyVolume();
  }

  // The element could not go on: its link ran out, or the connection dropped.
  failed(): void {
    if (!this.live) return;
    this.#place = this.#sound.currentTime || this.#place;
    if (this.#renewedAt !== null && Math.abs(this.#place - this.#renewedAt) < SAME_PLACE)
      return this.#giveUp({ kind: "unplayable" });
    this.#renewedAt = this.#place;
    void this.#open();
  }

  async #open(): Promise<void> {
    if (!this.#song) return;
    this.#link = "coming";
    const turn = ++this.#asked;
    try {
      const link = await this.#linkFor(this.#song.id);
      if (turn !== this.#asked) return;
      this.#link = "here";
      this.#sound.src = this.#place ? `${link}#t=${this.#place}` : link;
      if (this.#wanted) this.#play();
    } catch (error) {
      if (turn === this.#asked) this.#giveUp(error);
    }
  }

  #play(): void {
    // A play cut short by a pause or another song is no trouble; a real one reaches failed().
    this.#sound.play().catch(() => undefined);
  }

  #giveUp(error: unknown): void {
    this.#link = "none";
    this.#wanted = false;
    this.#renewedAt = null;
    this.#onTrouble(error);
  }

  #applyVolume(): void {
    this.#sound.volume = volumeFor(this.#song?.gain_db ?? null, this.#volume);
  }
}
