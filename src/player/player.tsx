import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useServer } from "../lib/context";
import { isBetween, useKept } from "../lib/preference";
import { useAirPlay, type AirPlay } from "./airplay";
import { Deck } from "./deck";
import { bindControls, describeTrack, showPlayback } from "./media-session";
import { playbackTime } from "./playback-time";
import { playedEnough } from "./plays";
import {
  addLast,
  addNext,
  advance,
  back,
  forgetQueue,
  jumpTo,
  loadQueue,
  revised,
  saveQueue,
  toggleShuffle,
  startOf,
  type ListedTrack,
  type Queue,
  type QueueTrack,
  type Revision,
} from "./queue";
import { loadRepeat, nextRepeat, saveRepeat, type Repeat } from "./repeat";

export interface PlayerActions {
  play(queue: Queue): void;
  toggle(): void;
  resume(): void;
  pause(): void;
  next(): void;
  previous(): void;
  jump(index: number): void;
  addNext(songs: ListedTrack[]): void;
  addLast(songs: ListedTrack[]): void;
  // After songs were edited or deleted.
  revise(revise: Revision): void;
  seek(seconds: number): void;
  toggleShuffle(): void;
  cycleRepeat(): void;
  // From 0 to 1.
  setVolume(volume: number): void;
  changeVolume(by: number): void;
  toggleMute(): void;
  // Gives the media keys and Now Playing back to the music, after a video had them.
  showControls(): void;
}

export interface Player extends PlayerActions {
  queue: Queue | null;
  track: QueueTrack | null;
  repeat: Repeat;
  volume: number;
  muted: boolean;
  playing: boolean;
  hasNext: boolean;
  airPlay: AirPlay;
  // Why the song won't play, until something else is tried.
  trouble: unknown;
}

const PlayerContext = createContext<Player | null>(null);

export function usePlayer(): Player {
  const player = useContext(PlayerContext);
  if (!player) throw new Error("usePlayer needs a PlayerProvider");
  return player;
}

// One <audio> element for the whole app, worked by the deck. The queue is kept between launches, so the
// app opens where it stopped, paused, and fetches nothing until Play.
//
// Where the song is goes to playbackTime, not to the context, so a page draws again only when the song or
// play and pause change.
export function PlayerProvider({ children }: { children: ReactNode }) {
  const server = useServer();
  const audio = useRef<HTMLAudioElement>(null);
  const deck = useRef<Deck>(null);
  const [queue, setQueue] = useState<Queue | null>(() => loadQueue(localStorage));
  const [repeat, setRepeat] = useState<Repeat>(() => loadRepeat(localStorage));
  const [volume, keepVolume] = useKept("volume", 1, isBetween(0, 1));
  const [muted, setMuted] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [trouble, setTrouble] = useState<unknown>(null);
  const airPlay = useAirPlay(audio);
  const recorded = useRef(false);
  const track = queue?.tracks[queue.index] ?? null;
  const session = "mediaSession" in navigator ? navigator.mediaSession : null;

  useEffect(() => {
    if (queue) saveQueue(localStorage, queue);
  }, [queue]);
  useEffect(() => saveRepeat(localStorage, repeat), [repeat]);

  // Acts on the deck, then shows what it is doing.
  const work = (act: (deck: Deck) => void) => {
    setTrouble(null);
    act(deck.current!);
    setPlaying(deck.current!.wanted);
  };

  const start = (next: QueueTrack, play: boolean) => {
    recorded.current = false;
    playbackTime.set({ current: 0, duration: next.duration ?? 0 });
    if (session) describeTrack(session, next, (init) => new MediaMetadata(init));
    work((deck) => deck.load(next, play));
  };

  const load = (next: Queue | null, play: boolean) => {
    if (!next) return;
    setQueue(next);
    start(next.tracks[next.index]!, play);
  };

  const now: PlayerActions = {
    play: (next) => load(next, true),
    toggle: () => (deck.current!.wanted ? now.pause() : now.resume()),
    resume: () => work((deck) => deck.resume()),
    pause: () => work((deck) => deck.pause()),
    next: () => load(queue && advance(queue, repeat), true),
    previous: () => {
      if (!queue) return;
      const { queue: before, restart } = back(queue, playbackTime.read().current);
      if (restart) now.seek(0);
      else load(before, deck.current!.wanted);
    },
    jump: (index) => load(queue && jumpTo(queue, index), true),
    // With nothing playing, there is nothing to come after: they play.
    addNext: (songs) => (queue ? setQueue(addNext(queue, songs)) : load(startOf(songs), true)),
    addLast: (songs) => (queue ? setQueue(addLast(queue, songs)) : load(startOf(songs), true)),
    revise: (revise) => {
      if (!queue || !track) return;
      const next = revised(queue, revise);
      if (!next) {
        setQueue(null);
        forgetQueue(localStorage);
        if (session) session.metadata = null;
        return work((deck) => deck.unload());
      }
      const same = revise(track);
      // After the last one there is nothing to go on with.
      const goesOn = queue.tracks.slice(queue.index + 1).some((one) => revise(one));
      if (!same) return load(next, goesOn && deck.current!.wanted);
      setQueue(next);
      if (session) describeTrack(session, same, (init) => new MediaMetadata(init));
    },
    seek: (seconds) => {
      deck.current!.seek(seconds);
      playbackTime.set({ ...playbackTime.read(), current: seconds });
    },
    toggleShuffle: () => queue && setQueue(toggleShuffle(queue)),
    cycleRepeat: () => setRepeat(nextRepeat(repeat)),
    setVolume: (next) => {
      keepVolume(next);
      setMuted(false);
    },
    // Rounded, since ten steps of 0.1 don't add up to 1.
    changeVolume: (by) => now.setVolume(Math.min(1, Math.max(0, Math.round((volume + by) * 100) / 100))),
    toggleMute: () => setMuted(!muted),
    showControls: () => {
      if (!session) return;
      bindControls(session, actions);
      if (track) describeTrack(session, track, (init) => new MediaMetadata(init));
    },
  };
  // Steady functions that call the latest ones, so the media keys and the menu, bound once, never act on
  // an old queue.
  const latest = useRef(now);
  latest.current = now;
  const actions = useMemo<PlayerActions>(
    () => ({
      play: (next) => latest.current.play(next),
      toggle: () => latest.current.toggle(),
      resume: () => latest.current.resume(),
      pause: () => latest.current.pause(),
      next: () => latest.current.next(),
      previous: () => latest.current.previous(),
      jump: (index) => latest.current.jump(index),
      addNext: (songs) => latest.current.addNext(songs),
      addLast: (songs) => latest.current.addLast(songs),
      revise: (revise) => latest.current.revise(revise),
      seek: (seconds) => latest.current.seek(seconds),
      toggleShuffle: () => latest.current.toggleShuffle(),
      cycleRepeat: () => latest.current.cycleRepeat(),
      setVolume: (next) => latest.current.setVolume(next),
      changeVolume: (by) => latest.current.changeVolume(by),
      toggleMute: () => latest.current.toggleMute(),
      showControls: () => latest.current.showControls(),
    }),
    [],
  );

  // The deck, with the kept queue's song in it, paused.
  useEffect(() => {
    deck.current = new Deck(
      audio.current!,
      (id) => server.stream("song", id),
      (error) => {
        setTrouble(error);
        setPlaying(false);
      },
    );
    if (track) start(track, false);
    // An <audio> plays on after it leaves the page, and signing out takes it off.
    return () => deck.current!.pause();
    // Once, on opening: later songs start from the action that chose them.
  }, []);

  useEffect(() => {
    if (session) bindControls(session, actions);
  }, [session, actions]);

  useEffect(() => deck.current!.setVolume(muted ? 0 : volume), [volume, muted]);

  const showTime = () => {
    if (!deck.current!.live) return;
    const { currentTime: current, duration: known, paused } = audio.current!;
    const duration = known || track?.duration || 0;
    playbackTime.set({ current, duration });
    if (session) showPlayback(session, !paused, current, duration);
    if (track && !recorded.current && playedEnough(current, duration)) {
      recorded.current = true;
      // A play that isn't recorded is no reason to disturb the listener.
      server.change("POST", "/web/plays", { track_id: track.id }).catch(() => undefined);
    }
  };

  const onPause = () => {
    deck.current!.paused();
    setPlaying(deck.current!.wanted);
    showTime();
  };

  const onEnded = () => {
    const next = queue && (repeat === "one" ? queue : advance(queue, repeat));
    if (next) load(next, true);
    else work((deck) => deck.pause());
  };

  const player = useMemo<Player>(
    () => ({
      ...actions,
      queue,
      track,
      repeat,
      volume,
      muted,
      playing,
      trouble,
      airPlay,
      hasNext: queue !== null && advance(queue, repeat) !== null,
    }),
    [actions, queue, track, repeat, volume, muted, playing, trouble, airPlay],
  );

  return (
    <PlayerContext.Provider value={player}>
      {children}
      <audio
        ref={audio}
        onPlay={showTime}
        onPause={onPause}
        onTimeUpdate={showTime}
        onLoadedMetadata={showTime}
        onEnded={onEnded}
        onError={() => deck.current!.failed()}
      />
    </PlayerContext.Provider>
  );
}
