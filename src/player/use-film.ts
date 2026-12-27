import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type RefObject } from "react";
import { useServer } from "../lib/context";
import type { Video } from "../library";
import { episodeLabel, worthSaving } from "../videos";
import { useOpenFilm, type FilmControls } from "./film-controls";
import { bindControls, showPlayback } from "./media-session";
import { usePlayer } from "./player";

const [BACK, FORWARD] = [10, 30];
// Seconds. Failing again this close to where its link was renewed is no expired link.
const SAME_PLACE = 5;

const session = "mediaSession" in navigator ? navigator.mediaSession : null;

// Plays a video in the element: from where it was left, keeping its place on the server as it goes.
export function useFilm(element: RefObject<HTMLVideoElement | null>, video: Video, firstLink: string) {
  const server = useServer();
  const client = useQueryClient();
  const music = usePlayer();
  const open = useOpenFilm();
  const [link, setLink] = useState(firstLink);
  const [time, setTime] = useState({ current: video.position, duration: video.duration ?? 0 });
  const [playing, setPlaying] = useState(false);
  const [waiting, setWaiting] = useState(true);
  const [failed, setFailed] = useState(false);
  const place = useRef(video.position);
  const saved = useRef(video.position);
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const renewedAt = useRef<number | null>(null);

  const save = () => {
    const film = element.current;
    // Nothing to save until it has opened: one that never did keeps the place it had.
    if (!film?.readyState || film.currentTime === saved.current) return;
    saved.current = film.currentTime;
    // The next save has the newer place anyway.
    saving.current = server
      .change("PUT", `/web/videos/${video.id}/position`, { position: saved.current })
      .catch(() => undefined);
  };
  const seek = (seconds: number) => {
    const film = element.current!;
    film.currentTime = Math.min(Math.max(seconds, 0), film.duration || video.duration || 0);
    place.current = film.currentTime;
    setTime((now) => ({ ...now, current: film.currentTime }));
  };
  // A play cut short is no trouble, and a real one reaches onError.
  const resume = () => void element.current!.play().catch(() => undefined);
  const controls: FilmControls = {
    resume,
    pause: () => element.current!.pause(),
    toggle: () => (element.current!.paused ? resume() : element.current!.pause()),
    previous: () => seek(element.current!.currentTime - BACK),
    next: () => seek(element.current!.currentTime + FORWARD),
    seek,
  };

  // Only one thing plays, and the controls are the video's until it closes.
  useEffect(() => {
    const film = element.current!;
    music.pause();
    open.current = controls;
    if (session) {
      const album = [video.folder?.name, episodeLabel(video)].filter(Boolean).join(", ");
      session.metadata = new MediaMetadata({ title: video.title, artist: album });
      bindControls(session, controls);
    }
    return () => {
      open.current = null;
      if (session) music.showControls();
      // Read now: by the time it is saved the element is gone.
      element.current ??= film;
      save();
      film.pause();
      // The lists show how far it got, so they wait for the last save, whenever that began.
      void saving.current.then(() =>
        Promise.all(["videos", "show", "home"].map((name) => client.invalidateQueries({ queryKey: [name] }))),
      );
    };
    // Once for each video: the page mounts another for the next.
  }, []);

  const { volume, muted } = music;
  useEffect(() => void (element.current!.volume = muted ? 0 : volume), [element, volume, muted]);

  const renew = async () => {
    renewedAt.current = place.current;
    setFailed(false);
    setWaiting(true);
    try {
      const next = await server.stream("video", video.id);
      // The same link again would load nothing by itself.
      if (next === link) element.current?.load();
      else setLink(next);
    } catch {
      setFailed(true);
    }
  };

  return {
    ...controls,
    link,
    time,
    playing,
    waiting,
    failed,
    again: () => {
      renewedAt.current = null;
      void renew();
    },
    events: {
      onLoadedMetadata: () => {
        element.current!.currentTime = place.current;
        resume();
      },
      onTimeUpdate: () => {
        const { currentTime, duration, paused, readyState } = element.current!;
        // WebKit says 0 while a new link loads. That is no place to keep.
        if (!readyState) return;
        place.current = currentTime;
        const known = duration || video.duration || 0;
        setTime({ current: currentTime, duration: known });
        if (session) showPlayback(session, !paused, currentTime, known);
        if (worthSaving(saved.current, currentTime)) save();
      },
      onPlay: () => setPlaying(true),
      onPlaying: () => setWaiting(false),
      onCanPlay: () => setWaiting(false),
      onWaiting: () => setWaiting(true),
      onPause: () => {
        setPlaying(false);
        save();
      },
      // A link runs out behind a long pause, so the first failure gets a new one, where it was.
      onError: () => {
        const again = renewedAt.current !== null && Math.abs(place.current - renewedAt.current) < SAME_PLACE;
        if (again) setFailed(true);
        else void renew();
      },
    },
  };
}
