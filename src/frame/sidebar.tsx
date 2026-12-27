import { useQuery } from "@tanstack/react-query";
import type { KeyboardEvent, PointerEvent, ReactNode } from "react";
import { NavLink } from "react-router";
import { Mosaic } from "../components/cover";
import {
  AlbumsIcon,
  ArtistsIcon,
  DownloadIcon,
  HeartIcon,
  HomeIcon,
  PlaylistsIcon,
  UploadIcon,
  VideosIcon,
} from "../components/icons";
import { isMac } from "../lib/platform";
import { isBetween, useKept } from "../lib/preference";
import { keysFor, type Section } from "../lib/shortcuts";
import { useServer } from "../lib/context";
import { useDownloads } from "../downloads";
import { useLibrary, type ListedPlaylist } from "../library";
import { usePins } from "./pins";
import { UpdateOffer } from "./update-offer";

const [NARROWEST, WIDEST] = [180, 360];

export const PLACES: { section: Section; to: string; name: string; Icon: typeof HomeIcon }[] = [
  { section: "home", to: "/", name: "Home", Icon: HomeIcon },
  { section: "playlists", to: "/playlists", name: "Playlists", Icon: PlaylistsIcon },
  { section: "artists", to: "/artists", name: "Artists", Icon: ArtistsIcon },
  { section: "albums", to: "/albums", name: "Albums", Icon: AlbumsIcon },
  { section: "videos", to: "/videos", name: "Videos", Icon: VideosIcon },
  { section: "downloads", to: "/downloads", name: "Downloads", Icon: DownloadIcon },
];

export function Sidebar({ onSignOut }: { onSignOut(): void }) {
  const [width, keepWidth] = useKept("sidebar", 220, isBetween(NARROWEST, WIDEST));
  const { data: playlists = [] } = useQuery(useLibrary().playlists);
  const pins = usePins();
  const { uploads } = useServer();
  const { going, left } = useDownloads();
  // A playlist deleted elsewhere is simply not there.
  const pinned = pins.ids.flatMap((id) => playlists.find((playlist) => playlist.id === id) ?? []);

  return (
    <div className="relative shrink-0 border-r border-line bg-canvas/60" style={{ width }}>
      <nav aria-label="Library" className="flex h-full flex-col">
        {/* The window's own buttons sit here on a Mac. */}
        <div data-tauri-drag-region className={`shrink-0 ${isMac ? "h-13" : "h-3"}`} />
        <ul className="px-2">
          {PLACES.map(({ section, to, name, Icon }) => (
            <Entry
              key={section}
              to={to}
              name={name}
              keys={keysFor(section, isMac)}
              icon={<Icon className="size-4.5" />}
              count={section === "downloads" && going ? left.length : 0}
            />
          ))}
        </ul>
        {pinned.length > 0 && (
          <>
            <h2 className="px-4 pt-5 pb-1 text-[13px] font-semibold text-muted">Pinned</h2>
            <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
              {pinned.map((playlist) => (
                <Entry
                  key={playlist.id}
                  to={`/playlists/${playlist.id}`}
                  name={playlist.name}
                  icon={<PinPicture playlist={playlist} />}
                />
              ))}
            </ul>
          </>
        )}
        <div className="mt-auto flex shrink-0 flex-col px-2 pb-2">
          <UpdateOffer />
          <button
            type="button"
            aria-label="Upload music…"
            onClick={() => void uploads.choose("files")}
            className="sidebar-entry group"
          >
            <UploadIcon className="size-4.5" />
            <span className="min-w-0 flex-1 truncate text-left">Upload music…</span>
            <kbd className="hidden text-xs text-faint group-hover:inline">{keysFor("upload", isMac)}</kbd>
          </button>
          {/* A Mac has it in the menu bar. */}
          {!isMac && (
            <button type="button" onClick={onSignOut} className="sidebar-entry">
              Sign out
            </button>
          )}
        </div>
      </nav>
      <Edge width={width} onWidth={(next) => keepWidth(Math.min(WIDEST, Math.max(NARROWEST, next)))} />
    </div>
  );
}

const PinPicture = ({ playlist }: { playlist: ListedPlaylist }) =>
  playlist.id === "favorites" ? (
    <HeartIcon className="size-4.5 text-primary-strong" />
  ) : (
    <Mosaic ids={playlist.cover_ids.slice(0, 1)} className="size-4.5 rounded-sm" />
  );

function Entry({
  to,
  name,
  icon,
  keys,
  count = 0,
}: {
  to: string;
  name: string;
  icon: ReactNode;
  keys?: string | null;
  // How many are on their way there.
  count?: number;
}) {
  return (
    <li>
      <NavLink to={to} end={to === "/"} aria-label={name} draggable={false} className="sidebar-entry group">
        {icon}
        <span className="min-w-0 flex-1 truncate">{name}</span>
        {count > 0 && <span className="text-xs text-muted tabular-nums group-hover:hidden">{count}</span>}
        {keys && <kbd className="hidden text-xs text-faint group-hover:inline">{keys}</kbd>}
      </NavLink>
    </li>
  );
}

// The line to drag. The arrows move it too.
function Edge({ width, onWidth }: { width: number; onWidth(width: number): void }) {
  const drag = (event: PointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) onWidth(event.clientX);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowLeft: -10, ArrowRight: 10 }[event.key];
    if (!step || event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    onWidth(width + step);
  };
  return (
    <div
      role="separator"
      aria-label="Sidebar width"
      aria-orientation="vertical"
      aria-valuenow={width}
      aria-valuemin={NARROWEST}
      aria-valuemax={WIDEST}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
      onPointerMove={drag}
      className="absolute inset-y-0 -right-1 z-10 w-2 cursor-col-resize hover:bg-line-strong/40 focus-visible:bg-interactive focus-visible:outline-none"
    />
  );
}
