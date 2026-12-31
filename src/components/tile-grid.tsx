import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { Link } from "react-router";
import { useKeptHere } from "../frame/places";
import { useListPlace } from "../frame/scroller";
import { useTouch } from "../lib/window";
import { PlayIcon } from "./icons";
import { Menu, type MenuItem, type MenuPlace } from "./menu";
import { useLongPress } from "./use-long-press";

const GAP = 20;
const WORDS = 52;
const SHAPES = { square: { least: 148, height: 1 }, wide: { least: 208, height: 9 / 16 } };

export interface TileItem {
  key: string | number;
  to: string;
  picture: ReactNode;
  title: string;
  detail: string;
  onPlay?(): void;
  // For a right click, or a finger held there.
  menu?(): MenuItem[];
}

// Covers in as many columns as fit. Tab reaches the grid once, and the arrows move inside it.
export function TileGrid({
  items,
  shape = "square",
  rows: most = Infinity,
  main = false,
}: {
  items: TileItem[];
  shape?: keyof typeof SHAPES;
  // A shelf shows only its first rows.
  rows?: number;
  // The grid its page is about: it takes the focus when it opens, and Back finds its cover again.
  main?: boolean;
}) {
  const grid = useRef<HTMLDivElement>(null);
  const { top, width, scroller } = useListPlace(grid);
  const { least, height } = SHAPES[shape];
  const columns = Math.max(1, Math.floor((width + GAP) / (least + GAP)));
  const tile = (width - GAP * (columns - 1)) / columns;
  const shown = items.slice(0, columns * most);
  const lines = useVirtualizer({
    count: Math.ceil(shown.length / columns),
    getScrollElement: () => scroller,
    estimateSize: () => tile * height + WORDS + GAP,
    overscan: 3,
    scrollMargin: top,
  });
  useEffect(() => lines.measure(), [lines, tile]);

  const [active, setActive] = useKeptHere("cover", main, 0);
  const drawn = width > 0;
  // A finger needs no focus, and would see its ring.
  const touch = useTouch();
  const moving = useRef(main && !touch);
  // Covers are drawn once the page is measured, and as it scrolls, so this asks again until it's there.
  useEffect(() => {
    const cover = moving.current && grid.current?.querySelector<HTMLElement>(`[data-tile="${active}"]`);
    if (!cover) return;
    moving.current = false;
    // Not from under somebody typing in the search field.
    if (!document.activeElement?.matches("input")) cover.focus({ preventScroll: true });
  });

  const [menu, setMenu] = useState<{ place: MenuPlace; items: MenuItem[] } | null>(null);
  const openMenu = (index: number, place: MenuPlace) => {
    const items = shown[index]?.menu?.();
    if (!items) return;
    cover(index)?.focus({ preventScroll: true });
    setMenu({ place, items });
  };
  const press = useLongPress(openMenu);
  const cover = (index: number) => grid.current?.querySelector<HTMLElement>(`[data-tile="${index}"]`);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
      event.preventDefault();
      const { left = 0, top = 0 } = cover(active)?.getBoundingClientRect() ?? {};
      return openMenu(active, { x: left + 16, y: top + 16 });
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const steps: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns };
    const next = active + (steps[event.key] ?? 0);
    if (!steps[event.key] || !shown[next]) return;
    event.preventDefault();
    moving.current = true;
    setActive(next);
    lines.scrollToIndex(Math.floor(next / columns));
  };

  return (
    <div
      ref={grid}
      role="list"
      className="relative"
      style={{ height: Math.max(lines.getTotalSize() - GAP, 0) }}
      onKeyDown={onKeyDown}
    >
      {drawn &&
        lines.getVirtualItems().map((line) => (
          <div
            key={line.key}
            className="absolute inset-x-0 grid"
            style={{ top: line.start - top, gap: GAP, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
          >
            {shown.slice(line.index * columns, (line.index + 1) * columns).map((item, column) => {
              const index = line.index * columns + column;
              return (
                <Tile
                  key={item.key}
                  item={item}
                  index={index}
                  reachable={index === Math.min(active, shown.length - 1)}
                  onFocus={() => setActive(index)}
                  onMenu={(place) => openMenu(index, place)}
                  onPress={(event) => press(event, index)}
                />
              );
            })}
          </div>
        ))}
      {menu && (
        <Menu
          {...menu}
          onClose={() => {
            setMenu(null);
            cover(active)?.focus({ preventScroll: true });
          }}
        />
      )}
    </div>
  );
}

function Tile({
  item: { to, picture, title, detail, onPlay },
  index,
  reachable,
  onFocus,
  onMenu,
  onPress,
}: {
  item: TileItem;
  index: number;
  reachable: boolean;
  onFocus(): void;
  onMenu(place: MenuPlace): void;
  onPress(event: PointerEvent): void;
}) {
  return (
    <div
      role="listitem"
      className="tile"
      onPointerDown={onPress}
      onContextMenu={(event) => {
        event.preventDefault();
        onMenu({ x: event.clientX, y: event.clientY });
      }}
    >
      <Link
        to={to}
        data-tile={index}
        tabIndex={reachable ? 0 : -1}
        aria-label={`${title}, ${detail}`}
        onFocus={onFocus}
        className="block rounded-lg"
        draggable={false}
      >
        {picture}
        <span className="block truncate pt-2 font-medium">{title}</span>
        <span className="block truncate text-[13px] text-muted">{detail}</span>
      </Link>
      {onPlay && (
        <button type="button" tabIndex={-1} aria-label={`Play ${title}`} onClick={onPlay} className="tile-play">
          <PlayIcon className="size-5" />
        </button>
      )}
    </div>
  );
}
