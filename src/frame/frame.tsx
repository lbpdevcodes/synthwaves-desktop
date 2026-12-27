import { useEffect, useMemo, useRef, useState } from "react";
import { Outlet, useLocation, useMatch, useNavigate } from "react-router";
import { useOverThePage, OverThePageProvider } from "../editing/over-the-page";
import { useNewPlaylist } from "../editing/playlist-dialogs";
import { useServer } from "../lib/context";
import { isMac } from "../lib/platform";
import { isYesOrNo, useKept } from "../lib/preference";
import { actionFor, focusOf, type Action } from "../lib/shortcuts";
import { useOpenFilm } from "../player/film-controls";
import { FullScreenProvider } from "../player/full-screen";
import { usePlayer } from "../player/player";
import { PinsProvider } from "./pins";
import { useDownloadTrouble } from "./download-trouble";
import { Jump } from "./jump";
import { NowPlaying } from "./now-playing";
import { pageNumber, useScrollPlace } from "./places";
import { PlayerBar } from "./player-bar";
import { QueuePanel } from "./queue-panel";
import { ScrollerProvider } from "./scroller";
import { PLACES, Sidebar } from "./sidebar";
import { Toolbar } from "./toolbar";
import { Uploads } from "./uploads";

const VOLUME_STEP = 0.1;
// These open something of their own, so a question in the way goes.
const OPENS = ["jump", "search", "queue", "now_playing", "new_playlist", "upload", "upload_folder"];

// The window: the sidebar, search always on top, the page, the queue beside it and the player below.
export function Frame({ onSignOut }: { onSignOut(): void }) {
  return (
    <PinsProvider>
      <OverThePageProvider>
        <Window onSignOut={onSignOut} />
      </OverThePageProvider>
    </PinsProvider>
  );
}

function Window({ onSignOut }: { onSignOut(): void }) {
  const search = useRef<HTMLInputElement>(null);
  const [page, setPage] = useState<HTMLElement | null>(null);
  const [queueShown, showQueue] = useKept("queue-shown", false, isYesOrNo);
  const [nowPlaying, showNowPlaying] = useState(false);
  const [jumping, setJumping] = useState(false);
  const newPlaylist = useNewPlaylist();
  const { leave } = useOverThePage();
  const watching = useMatch("/videos/:id") !== null;
  useActions({
    watching,
    onSignOut,
    onJump: () => setJumping(!jumping),
    onNowPlaying: () => showNowPlaying(!nowPlaying),
    onNewPlaylist: newPlaylist,
    onAny: (action) => {
      if (action !== "jump") setJumping(false);
      if (OPENS.includes(action)) leave();
    },
    onSearch: () => {
      search.current?.focus();
      search.current?.select();
    },
    onQueue: () => showQueue(!queueShown),
  });

  const { pathname, key } = useLocation();
  // Going anywhere shows the page gone to.
  useEffect(() => showNowPlaying(false), [key]);
  // So does a queue that lost its last song.
  const silent = usePlayer().queue === null;
  useEffect(() => void (silent && showNowPlaying(false)), [silent]);
  useScrollPlace(page);
  useDownloadTrouble();

  return (
    <FullScreenProvider watching={watching}>
      <div className="flex h-full flex-col">
        <div className="relative flex min-h-0 flex-1">
          <Sidebar onSignOut={onSignOut} />
          <div className="flex min-w-0 flex-1 flex-col">
            <Toolbar search={search} />
            <main key={pathname} ref={setPage} className="min-h-0 flex-1 overflow-y-auto px-6 pt-2 pb-8">
              <ScrollerProvider value={page}>
                <Outlet />
              </ScrollerProvider>
            </main>
          </div>
          {nowPlaying && <NowPlaying besideQueue={queueShown} onClose={() => showNowPlaying(false)} />}
          {queueShown && <QueuePanel onClose={() => showQueue(false)} />}
        </div>
        <Uploads besideQueue={queueShown} watching={watching} />
        {jumping && <Jump onClose={() => setJumping(false)} />}
        <PlayerBar
          queueShown={queueShown}
          onQueue={() => showQueue(!queueShown)}
          onNowPlaying={() => showNowPlaying(!nowPlaying)}
        />
      </div>
    </FullScreenProvider>
  );
}

// One list of what the menu bar and the keys can do, whichever asked.
function useActions({
  watching,
  onSignOut,
  onSearch,
  onQueue,
  onJump,
  onNowPlaying,
  onNewPlaylist,
  onAny,
}: {
  watching: boolean;
  onSignOut(): void;
  onSearch(): void;
  onQueue(): void;
  onJump(): void;
  onNowPlaying(): void;
  onNewPlaylist(): void;
  // Before anything that isn't a jump: what lies over the page goes.
  onAny(action: string): void;
}) {
  const server = useServer();
  const navigate = useNavigate();
  const player = usePlayer();
  const film = useOpenFilm();
  const go = Object.fromEntries(PLACES.map(({ section, to }) => [section, () => void navigate(to)]));
  // Behind an open video these would change what can't be seen.
  const unseen = (act: () => void) => () => watching || act();
  // One that is still loading has nothing to work, and the music stays as it was.
  const played = () => (watching ? film.current : player);
  const actions: Partial<Record<Action, () => void>> = {
    toggle: () => played()?.toggle(),
    next: () => played()?.next(),
    previous: () => played()?.previous(),
    louder: () => player.changeVolume(VOLUME_STEP),
    quieter: () => player.changeVolume(-VOLUME_STEP),
    jump: onJump,
    shuffle: unseen(player.toggleShuffle),
    repeat: unseen(player.cycleRepeat),
    queue: unseen(onQueue),
    search: unseen(onSearch),
    now_playing: unseen(onNowPlaying),
    new_playlist: unseen(onNewPlaylist),
    upload: unseen(() => void server.uploads.choose("files")),
    upload_folder: unseen(() => void server.uploads.choose("folders")),
    // The history can hold pages from before this sign-in, which have no number or come before the first.
    back: () => void (pageNumber() > 0 && navigate(-1)),
    forward: () => void navigate(1),
    sign_out: onSignOut,
    ...go,
  };
  const latest = useRef(actions);
  latest.current = actions;
  const before = useRef(onAny);
  before.current = onAny;
  const act = useMemo(
    () => (action: string) => {
      before.current(action);
      latest.current[action as Action]?.();
    },
    [],
  );

  useEffect(() => server.onMenu(act), [server, act]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const action = event.defaultPrevented ? null : actionFor(event, focusOf(document.activeElement), isMac);
      if (!action) return;
      event.preventDefault();
      act(action);
    };
    // The web view's own menu offers to reload the page. A field keeps its Cut and Paste.
    const onContextMenu = (event: MouseEvent) => focusOf(event.target as Element) === "field" || event.preventDefault();
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("contextmenu", onContextMenu);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("contextmenu", onContextMenu);
    };
  }, [act]);
}
