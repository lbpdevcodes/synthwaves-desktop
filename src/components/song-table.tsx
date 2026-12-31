import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useId, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { useKeptHere } from "../frame/places";
import { useListPlace } from "../frame/scroller";
import { hasCommandKey } from "../lib/platform";
import { useCompact, useTouch } from "../lib/window";
import { useAddToPlaylist } from "../editing/playlist-dialogs";
import { useSongDialogs } from "../editing/song-dialogs";
import { movedTo, placeAfterStep } from "../lists/moving";
import { clamped, extendTo, moved, NONE, only, toggled } from "../lists/selection";
import { nextSort, sorted, type Column, type Sort } from "../lists/sorting";
import { useRowKeys } from "../lists/use-row-keys";
import { clock } from "../player/clock";
import { usePlayer } from "../player/player";
import { playFrom, type ListedTrack } from "../player/queue";
import { Cover } from "./cover";
import { DownloadMark } from "./download";
import { GripIcon, MoreIcon, PlayIcon } from "./icons";
import { Menu, type MenuPlace } from "./menu";
import { useSongMenu } from "./song-menu";
import { useLongPress } from "./use-long-press";
import { useRowDrag } from "./use-row-drag";

const ROW = 36;
const NARROW_ROW = 48;
// Room for a finger, and for one line or two.
const TOUCH_ROW = 44;
const NARROW_TOUCH_ROW = 52;
const HEAD = 32;

type Row = Omit<ListedTrack, "has_audio"> & { has_audio?: boolean };

const COLUMNS: { by: Column; name: string }[] = [
  { by: "title", name: "Title" },
  { by: "artist", name: "Artist" },
  { by: "album", name: "Album" },
  { by: "duration", name: "Time" },
];

// Songs as rows: a click chooses one, and a double click, a finger's tap or Return plays the list from it. The table
// itself has the focus, and says which row is chosen, so the arrows work in a list of any length.
export function SongTable({
  label,
  songs: given,
  numbered = false,
  narrow: beside = false,
  current,
  onPlay,
  main = true,
  chosenFirst,
  onOrder,
  onTakeOut,
  marks = true,
}: {
  label: string;
  songs: Row[];
  // An album's songs show their place in it, and keep it. Others show their cover, artist and album.
  numbered?: boolean;
  // Room for the title and artist only, one above the other.
  narrow?: boolean;
  // The row chosen before anybody has chosen one, for a list opened somewhere along it.
  chosenFirst?: number;
  // Which row is playing. Left out, it is the player's song, wherever it is in the list.
  current?: number;
  onPlay?(index: number): void;
  // The list its page is about: it takes the focus when it opens, sorts, and Back finds it as it was.
  main?: boolean;
  // For a list that can be put in order, given each row's old place, and one that songs can leave.
  onOrder?(order: number[]): void;
  onTakeOut?(rows: ReadonlySet<number>): void;
  // Whether it says which songs are on this computer. In a list of just those it says nothing.
  marks?: boolean;
}) {
  const touch = useTouch();
  const compact = useCompact();
  const narrow = beside || compact;
  const player = usePlayer();
  const menuFor = useSongMenu();
  const addToPlaylist = useAddToPlaylist();
  const dialogs = useSongDialogs();
  const table = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const id = useId();
  const sorts = main && !numbered && !narrow;

  // Somebody who came for one song finds it chosen.
  const wanted = (useLocation().state as { song?: number } | null)?.song;
  const cameFor = main && wanted !== undefined ? given.findIndex((song) => song.id === wanted) : -1;
  const first = cameFor >= 0 ? cameFor : (chosenFirst ?? (main ? 0 : -1));

  const [sort, setSort] = useKeptHere<Sort | null>("sort", main, null);
  const songs = sorted(given, sort);
  const [kept, setSelection] = useKeptHere("rows", main, first < 0 ? NONE : only(first));
  const selection = clamped(kept, songs.length);
  const [menu, setMenu] = useState<MenuPlace | null>(null);

  const { top, scroller } = useListPlace(body);
  const height = touch ? (narrow ? NARROW_TOUCH_ROW : TOUCH_ROW) : narrow ? NARROW_ROW : ROW;
  const rows = useVirtualizer({
    count: songs.length,
    getScrollElement: () => scroller,
    estimateSize: () => height,
    initialOffset: Math.max(chosenFirst ?? 0, 0) * height,
    overscan: 12,
    scrollMargin: top,
    scrollPaddingStart: sorts ? HEAD : 0,
  });

  const takeFocus = () => table.current?.focus({ preventScroll: true });
  useEffect(() => {
    // Not from under somebody typing in the search field. A finger needs no focus, and would see its ring.
    if (main && !touch && !document.activeElement?.matches("input")) takeFocus();
  }, [main, touch]);
  useEffect(() => {
    if (scroller && cameFor >= 0) rows.scrollToIndex(cameFor);
    // Once, when there is something to scroll.
  }, [scroller]);

  const play = (index: number) => {
    if (onPlay) return onPlay(index);
    const queue = playFrom(songs as ListedTrack[], index);
    if (queue) player.play(queue);
  };
  const sortBy = (by: Column) => {
    const next = nextSort(sort, by);
    const after = sorted(given, next);
    setSort(next);
    setSelection(moved(selection, (row) => after.indexOf(songs[row]!)));
    takeFocus();
  };
  // Sorted, a list has no places of its own to move to.
  const canMove = onOrder !== undefined && !sort;
  const moveTo = (place: number) => {
    const order = movedTo(songs.length, selection.rows, place);
    if (!canMove || !selection.rows.size || order.every((row, index) => row === index)) return;
    onOrder(order);
    const next = moved(selection, (row) => order.indexOf(row));
    setSelection(next);
    rows.scrollToIndex(next.at);
  };
  const drag = useRowDrag({ body, scroller, height, count: songs.length, onDrop: moveTo });
  const chosen = [...selection.rows].sort((a, b) => a - b).map((row) => songs[row]!);
  const edit = {
    add: () => selection.rows.size > 0 && addToPlaylist(chosen.map(({ id }) => id)),
    // By their places in the list as it was given, whichever way it is sorted.
    takeOut: onTakeOut && (() => onTakeOut(new Set([...selection.rows].map((row) => given.indexOf(songs[row]!))))),
    editOne: () => chosen.length === 1 && dialogs.edit(chosen[0]!),
    remove: () => dialogs.remove(chosen),
  };
  const openMenu = (index: number, place: MenuPlace) => {
    if (!selection.rows.has(index)) setSelection(only(index));
    setMenu(place);
  };
  const press = useLongPress(openMenu);
  const onKeyDown = useRowKeys({
    names: () => songs.map(({ title }) => title),
    selection,
    onSelect: (next) => {
      setSelection(next);
      rows.scrollToIndex(next.at);
    },
    onOpen: play,
    onAdd: edit.add,
    onTakeOut: () => selection.rows.size > 0 && edit.takeOut?.(),
    onEdit: edit.editOne,
    onStep: (step) => moveTo(placeAfterStep(songs.length, selection.rows, step)),
    onMenu: (index) => {
      const { left = 0, bottom = 0 } = document.getElementById(`${id}-${index}`)?.getBoundingClientRect() ?? {};
      openMenu(index, { x: left + 48, y: bottom });
    },
  });
  const onMouseDown = (event: MouseEvent, index: number) => {
    // A finger's tap sends one too, and its click plays.
    if (event.button !== 0 || touch) return;
    // The table keeps the focus, and with it the arrows, when a link in the row is pressed.
    event.preventDefault();
    takeFocus();
    if (event.shiftKey) setSelection(extendTo(selection, index));
    else if (hasCommandKey ? event.metaKey : event.ctrlKey) setSelection(toggled(selection, index));
    // On a Mac, Control and a click is a right click.
    else if (!event.ctrlKey) {
      // Several chosen rows are dragged together, so choosing one of them waits for the button to come up.
      const together = canMove && selection.rows.has(index);
      if (!together) setSelection(only(index));
      if (canMove) drag.start(event.clientY, () => together && setSelection(only(index)));
    }
  };

  const startMove = (event: PointerEvent, index: number) => {
    event.stopPropagation();
    setSelection(only(index));
    drag.start(event.clientY, () => undefined, "pointer");
  };

  const columns = narrow ? "narrow" : numbered ? "numbered" : "full";
  return (
    <div
      ref={table}
      role="grid"
      aria-label={label}
      aria-rowcount={songs.length}
      aria-multiselectable
      aria-activedescendant={songs[selection.at] ? `${id}-${selection.at}` : undefined}
      tabIndex={0}
      onFocus={(event) => {
        if (event.target === table.current && selection.at < 0 && songs.length) setSelection(only(0));
      }}
      onKeyDown={(event) => event.target === table.current && onKeyDown(event)}
      className={`song-table songs-${columns} ${touch ? "songs-touch" : ""}`}
    >
      {sorts && (
        <div role="row" className="song-head">
          <span />
          {COLUMNS.map(({ by, name }) => (
            <Heading key={by} name={name} way={sort?.by === by ? sort : null} onClick={() => sortBy(by)} />
          ))}
          {touch && <span className="song-tools" />}
        </div>
      )}
      <div ref={body} role="presentation" className="relative" style={{ height: rows.getTotalSize() }}>
        {rows.getVirtualItems().map(({ index, start }) => {
          const song = songs[index]!;
          const isCurrent = current === undefined ? song.id === player.track?.id : index === current;
          return (
            <div
              key={index}
              id={`${id}-${index}`}
              role="row"
              aria-rowindex={index + 1}
              aria-selected={selection.rows.has(index)}
              aria-current={isCurrent || undefined}
              aria-disabled={song.has_audio === false || undefined}
              onMouseDown={(event) => onMouseDown(event, index)}
              onDoubleClick={() => touch || play(index)}
              onClick={() => touch && play(index)}
              onPointerDown={(event) => press(event, index)}
              onContextMenu={(event) => {
                event.preventDefault();
                openMenu(index, { x: event.clientX, y: event.clientY });
              }}
              className="song-row"
              style={{ top: start - top, height }}
            >
              <Lead song={song} number={numbered ? index + 1 : null} onPlay={touch ? undefined : () => play(index)} />
              <Cell>
                <span className="flex items-center gap-1.5">
                  <span data-title className="min-w-0 truncate font-medium">
                    {song.title}
                  </span>
                  {marks && <DownloadMark id={song.id} />}
                </span>
                {narrow && <span className="block truncate text-muted">{song.artist}</span>}
              </Cell>
              {columns !== "narrow" && (
                <Cell quiet>
                  {touch ? song.artist : <Going to={`/artists/${song.artist_id}`}>{song.artist}</Going>}
                </Cell>
              )}
              {columns === "full" && (
                <Cell quiet>{touch ? song.album : <Going to={`/albums/${song.album_id}`}>{song.album}</Going>}</Cell>
              )}
              <Cell quiet>
                <span className="block text-right tabular-nums">
                  {song.has_audio === false ? "No file" : clock(song.duration ?? 0)}
                </span>
              </Cell>
              {touch && (
                <Tools
                  title={song.title}
                  onMenu={(place) => openMenu(index, place)}
                  onMove={canMove ? (event) => startMove(event, index) : undefined}
                />
              )}
            </div>
          );
        })}
        {drag.line !== null && <div aria-hidden="true" className="drop-line" style={{ top: drag.line * height }} />}
      </div>
      {menu && (
        <Menu
          place={menu}
          items={menuFor(
            chosen.map((song) => ({ ...song, has_audio: song.has_audio !== false })),
            () => play(selection.at),
            edit,
          )}
          onClose={() => {
            setMenu(null);
            takeFocus();
          }}
        />
      )}
    </div>
  );
}

// A column's name. A click sorts by it, and says which way.
function Heading({ name, way, onClick }: { name: string; way: Sort | null; onClick(): void }) {
  return (
    <span role="columnheader" aria-sort={way ? (way.down ? "descending" : "ascending") : "none"}>
      <button type="button" onClick={onClick} className={way ? "text-ink" : undefined}>
        {name}
        {way && <span aria-hidden="true">{way.down ? " ↓" : " ↑"}</span>}
      </button>
    </span>
  );
}

const Cell = ({ children, quiet = false }: { children: ReactNode; quiet?: boolean }) => (
  <span role="gridcell" className={`truncate ${quiet ? "text-muted" : ""}`}>
    {children}
  </span>
);

// The arrows and Return work the table, so what is inside a row is for the mouse alone.
const Going = ({ to, children }: { to: string; children: ReactNode }) => (
  <Link
    to={to}
    tabIndex={-1}
    draggable={false}
    // Somebody holding a key is choosing rows, and there is no other tab to open.
    onClick={(event) => (event.shiftKey || event.metaKey || event.ctrlKey) && event.preventDefault()}
    className="hover:text-ink hover:underline"
  >
    {children}
  </Link>
);

// The number or the cover, which turns into Play under the mouse.
function Lead({ song, number, onPlay }: { song: Row; number: number | null; onPlay?(): void }) {
  return (
    <span role="gridcell" className="song-lead">
      {number === null ? (
        <Cover id={song.cover_id} className="size-full rounded-sm" />
      ) : (
        <span className="text-muted tabular-nums">{number}</span>
      )}
      {onPlay && song.has_audio !== false && (
        <button type="button" tabIndex={-1} aria-label={`Play ${song.title}`} onClick={onPlay} className="song-play">
          <PlayIcon className="size-4" />
        </button>
      )}
    </span>
  );
}

// What a mouse finds by a right click and by dragging, for a finger to see. A press here is not the row's.
function Tools({
  title,
  onMenu,
  onMove,
}: {
  title: string;
  onMenu(place: MenuPlace): void;
  onMove?(event: PointerEvent): void;
}) {
  return (
    <span
      role="gridcell"
      className="song-tools"
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label={`More for ${title}`}
        onClick={(event) => {
          const { right, bottom } = event.currentTarget.getBoundingClientRect();
          onMenu({ x: right, y: bottom });
        }}
      >
        <MoreIcon />
      </button>
      {onMove && (
        <span role="img" aria-label={`Move ${title}`} className="song-handle" onPointerDown={onMove}>
          <GripIcon />
        </span>
      )}
    </span>
  );
}
