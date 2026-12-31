import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { useNavigate, useParams } from "react-router";
import { AirPlayButton } from "../components/airplay-button";
import { IconButton, TextButton } from "../components/buttons";
import {
  BackTenIcon,
  CloseIcon,
  ForwardThirtyIcon,
  FullScreenIcon,
  LeaveFullScreenIcon,
  NextIcon,
  PauseIcon,
  PictureIcon,
  PlayIcon,
  SubtitlesIcon,
} from "../components/icons";
import { Menu, type MenuPlace } from "../components/menu";
import { SeekLine } from "../components/seek-line";
import { Volume } from "../components/volume";
import { pageNumber } from "../frame/places";
import { useServer } from "../lib/context";
import { isMac } from "../lib/platform";
import { useTouch } from "../lib/window";
import { focusOf } from "../lib/shortcuts";
import { wordsFor } from "../lib/trouble";
import type { Video } from "../library";
import { useAirPlay } from "../player/airplay";
import { clock } from "../player/clock";
import { usePicture } from "../player/picture";
import { usePlayer } from "../player/player";
import { useFilm } from "../player/use-film";
import { useFullScreen } from "../player/full-screen";
import { useSubtitles } from "../player/use-subtitles";
import { episodeLabel } from "../videos";

const CONTROLS_STAY = 2500;
const VOLUME_STEP = 0.1;

// So that Space and Escape work at once.
const takeFocus = (dialog: HTMLDialogElement | null) => dialog?.focus();
// WebKit leaves a track that a script added switched off, whatever its `default` says.
const show = (subtitles: HTMLTrackElement | null) => {
  if (subtitles) subtitles.track.mode = "showing";
};

// Back to the page it was opened from.
function useClose() {
  const navigate = useNavigate();
  return () => void (pageNumber() > 0 ? navigate(-1) : navigate("/videos", { replace: true }));
}

// A video over the whole window. Its place is read from the server each time, since it may have been
// watched elsewhere.
export function VideoPage() {
  const id = Number(useParams().id);
  const server = useServer();
  const [film, setFilm] = useState<{ video: Video; link: string } | null>(null);
  const [trouble, setTrouble] = useState<unknown>(null);

  useEffect(() => {
    let wanted = true;
    setTrouble(null);
    Promise.all([server.read<Video>(`/web/videos/${id}`), server.stream("video", id)]).then(
      ([video, link]) => wanted && setFilm({ video, link }),
      (error: unknown) => wanted && setTrouble(error),
    );
    return () => {
      wanted = false;
    };
  }, [server, id]);

  const close = useClose();
  if (film?.video.id === id) return <Player key={id} {...film} />;
  return (
    <dialog
      open
      ref={takeFocus}
      tabIndex={-1}
      onKeyDown={(event) => event.key === "Escape" && close()}
      className="film"
    >
      <header className="film-top">
        <span className="flex-1" />
        <IconButton label="Close video" tip="below-left" onClick={close}>
          <CloseIcon />
        </IconButton>
      </header>
      <div className="grid flex-1 place-items-center">
        {trouble === null ? <p className="text-muted">Loading…</p> : <p role="alert">{wordsFor(trouble)}</p>}
      </div>
    </dialog>
  );
}

function Player({ video, link }: { video: Video; link: string }) {
  const navigate = useNavigate();
  const { changeVolume, toggleMute } = usePlayer();
  const dialog = useRef<HTMLDialogElement>(null);
  const element = useRef<HTMLVideoElement>(null);
  const touch = useTouch();
  const film = useFilm(element, video, link);
  const subtitles = useSubtitles(video);
  const screen = useFullScreen();
  const airPlay = useAirPlay(element);
  const picture = usePicture(element);
  const [menu, setMenu] = useState<MenuPlace | null>(null);
  const [moved, setMoved] = useState({ times: 0, resting: false });
  // The picture is somewhere else, and this window is only its controls.
  const away = picture.floating ? "Playing in picture in picture" : airPlay.on ? "Playing over AirPlay" : null;
  const resting = moved.resting && film.playing && !menu && !film.failed && !away;

  const stir = () => setMoved(({ times }) => ({ times: times + 1, resting: false }));
  useEffect(() => {
    const timer = setTimeout(() => setMoved((now) => ({ ...now, resting: true })), CONTROLS_STAY);
    return () => clearTimeout(timer);
  }, [moved.times, film.playing]);
  // Nothing hovers over a film on a phone, so a tap brings the controls and takes them away.
  const tap = () => (resting ? stir() : setMoved((now) => ({ ...now, resting: true })));
  // A control that goes takes the focus with it, and the keys would go nowhere.
  // Before the page is drawn, or a key pressed as the video opens is lost.
  useLayoutEffect(() => {
    if (!dialog.current!.contains(document.activeElement)) dialog.current!.focus();
  }, [resting, film.failed]);

  const close = useClose();
  const playNext = () => video.next && void navigate(`/videos/${video.next.id}`, { replace: true });
  // The next episode is another element, which may not float by itself, and would play where nobody
  // looks. So a floating one ends here.
  const onEnded = () => (picture.floating ? picture.land() : playNext());
  const toggleFloat = () => {
    if (picture.floating) return picture.land();
    picture.float();
    void screen.leave();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    stir();
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target as HTMLElement;
    const keys: Record<string, () => void> = {
      Escape: () => void screen.leave().then((left) => left || close()),
      f: () => void screen.toggle(),
      c: subtitles.toggle,
      m: toggleMute,
      n: playNext,
      ...(picture.offered && { p: toggleFloat }),
      ...(focusOf(target) !== "control" && { " ": film.toggle }),
      // A slider has its own.
      ...(!target.matches("input") && {
        ArrowLeft: film.previous,
        ArrowRight: film.next,
        ArrowUp: () => changeVolume(VOLUME_STEP),
        ArrowDown: () => changeVolume(-VOLUME_STEP),
      }),
    };
    const act = keys[event.key.length === 1 ? event.key.toLowerCase() : event.key];
    if (!act) return;
    event.preventDefault();
    act();
  };
  const openSubtitles = (event: MouseEvent) => {
    const { right, top } = event.currentTarget.getBoundingClientRect();
    setMenu({ x: right, y: top, above: true });
  };

  const label = [video.folder?.name, episodeLabel(video)].filter(Boolean).join(", ");
  return (
    <dialog
      open
      ref={dialog}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onMouseMove={touch ? undefined : stir}
      onPointerDown={(event) => touch && event.target !== element.current && stir()}
      className={`film ${resting ? "cursor-none" : ""}`}
    >
      <video
        ref={element}
        src={film.link}
        playsInline
        preload="auto"
        className="absolute inset-0 size-full object-contain"
        onClick={touch ? tap : film.toggle}
        onDoubleClick={() => touch || void screen.toggle()}
        onEnded={onEnded}
        {...film.events}
      >
        {subtitles.address && (
          <track
            key={subtitles.address}
            ref={show}
            kind="subtitles"
            label={subtitles.chosen!.label}
            src={subtitles.address}
          />
        )}
      </video>
      {!resting && (
        <>
          <header data-tauri-drag-region className={`film-top ${isMac && !screen.full ? "pl-22" : ""}`}>
            <div className="pointer-events-none min-w-0 flex-1">
              <h1 className="truncate font-semibold">{video.title}</h1>
              {label && <p className="truncate text-[13px] text-muted">{label}</p>}
            </div>
            <IconButton label="Close video" tip="below-left" onClick={close}>
              <CloseIcon />
            </IconButton>
          </header>
          {away && !film.failed && (
            <p className="pointer-events-none absolute inset-0 grid place-content-center bg-media">{away}</p>
          )}
          {film.failed && (
            <div className="absolute inset-0 grid place-content-center justify-items-center gap-4 bg-media/80">
              <p role="alert">{wordsFor({ kind: "unplayable" })}</p>
              <TextButton onClick={film.again}>Try again</TextButton>
            </div>
          )}
          <footer className="film-foot">
            <SeekLine time={film.time} onSeek={film.seek} />
            <IconButton label={film.playing ? "Pause" : "Play"} action="toggle" tip="above-right" onClick={film.toggle}>
              {film.playing ? <PauseIcon /> : <PlayIcon />}
            </IconButton>
            <IconButton label="Back 10 seconds" onClick={film.previous}>
              <BackTenIcon />
            </IconButton>
            <IconButton label="Forward 30 seconds" onClick={film.next}>
              <ForwardThirtyIcon />
            </IconButton>
            <span className="px-2 text-[13px] text-muted tabular-nums max-[700px]:order-first max-[700px]:w-full">
              {clock(film.time.current)} / {clock(film.time.duration)}
              {film.waiting && !film.failed && ", loading…"}
              {subtitles.missing && ", the subtitles couldn't be loaded"}
            </span>
            <span className="flex-1" />
            {video.next && (
              <TextButton onClick={playNext}>
                <NextIcon className="size-4" /> Next episode
              </TextButton>
            )}
            {!touch && <Volume />}
            {video.subtitles.length > 0 && (
              <IconButton label="Subtitles" on={subtitles.chosen !== null} onClick={openSubtitles}>
                <SubtitlesIcon />
              </IconButton>
            )}
            <AirPlayButton airPlay={airPlay} />
            {picture.offered && (
              <IconButton
                label={picture.floating ? "Leave picture in picture" : "Picture in picture"}
                on={picture.floating}
                tip="left"
                onClick={toggleFloat}
              >
                <PictureIcon />
              </IconButton>
            )}
            {/* A phone's app has the whole screen as it is. */}
            {!touch && (
              <IconButton
                label={screen.full ? "Leave full screen" : "Full screen"}
                tip="left"
                onClick={() => void screen.toggle()}
              >
                {screen.full ? <LeaveFullScreenIcon /> : <FullScreenIcon />}
              </IconButton>
            )}
          </footer>
        </>
      )}
      {menu && (
        <Menu
          place={menu}
          items={[null, ...video.subtitles].map((one) => ({
            name: one?.label ?? "Off",
            on: (one?.id ?? null) === (subtitles.chosen?.id ?? null),
            onPick: () => subtitles.choose(one),
          }))}
          onClose={() => {
            setMenu(null);
            dialog.current?.focus();
          }}
        />
      )}
    </dialog>
  );
}
