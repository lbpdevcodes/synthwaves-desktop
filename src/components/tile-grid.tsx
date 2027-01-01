import { useVirtualizer } from "@tanstack/react-virtual";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { Link } from "react-router";
import { useKeptHere } from "../frame/places";
import { useListPlace } from "../frame/scroller";
import { useCompact, useTouch } from "../lib/window";
import type { View } from "../lists/view";
import { PlayIcon } from "./icons";
import { Menu, type MenuItem, type MenuPlace } from "./menu";
import { useLongPress } from "./use-long-press";

const GAP = 20;
const WORDS = 52;
// A list's rows, and its column names, which cover what scrolls under them.
const ROW = 44;
const TALL_ROW = 56;
const HEAD = 32;
const SHAPES = { square: { least: 148, height: 1 }, wide: { least: 208, height: 9 / 16 } };

export interface Fact {
  name: string;
  // Empty where it isn't known.
  value: string;
}

export interface TileItem {
  key: string | number;
  to: string;
  picture: ReactNode;
  title: string;
  detail: string;
  // What a list says in columns, in place of the detail. Every item names the same ones.
  facts?: Fact[];
  onPlay?(): void;
  // For a right click, or a finger held there.
  menu?(): MenuItem[];
}

// Covers in as many columns as fit, or a list with one to a row. Tab reaches it once, and the arrows move
// inside it.
export function TileGrid({
  items,
  view = "grid",
  shape = "square",
  rows: most = Infinity,
  main = false,
}: {
  items: TileItem[];
  view?: View;
  shape?: keyof typeof SHAPES;
  // A shelf shows only its first rows.
  rows?: number;
  // The grid its page is about: it takes the focus when it opens, and Back finds its cover again.
  main?: boolean;
}) {
  const grid = useRef<HTMLDivElement>(null);
  const { top, width, scroller } = useListPlace(grid);
  const { least, height } = SHAPES[shape];
  // A finger needs no focus, and would see its ring.
  const touch = useTouch();
  const compact = useCompact();
  const list = view === "list";
  const facts = (list && !compact && items[0]?.facts) || [];
  const columns = list ? 1 : Math.max(1, Math.floor((width + GAP) / (least + GAP)));
  const gap = list ? 0 : GAP;
  const tile = (width - GAP * (columns - 1)) / columns;
  const lineHeight = list ? (touch || compact ? TALL_ROW : ROW) : tile * height + WORDS;
  const shown = items.slice(0, columns * most);
  const lines = useVirtualizer({
    count: Math.ceil(shown.length / columns),
    getScrollElement: () => scroller,
    estimateSize: () => lineHeight + gap,
    overscan: 3,
    scrollMargin: top,
    scrollPaddingStart: facts.length ? HEAD : 0,
  });
  useEffect(() => lines.measure(), [lines, lineHeight, gap]);

  const [active, setActive] = useKeptHere("cover", main, 0);
  const drawn = width > 0;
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
    const sideways: Record<string, number> = list ? {} : { ArrowRight: 1, ArrowLeft: -1 };
    const steps: Record<string, number> = { ...sideways, ArrowDown: columns, ArrowUp: -columns };
    const next = active + (steps[event.key] ?? 0);
    if (!steps[event.key] || !shown[next]) return;
    event.preventDefault();
    moving.current = true;
    setActive(next);
    lines.scrollToIndex(Math.floor(next / columns));
  };

  const Item = list ? Row : Tile;
  return (
    <div className={list ? "-mx-2" : undefined}>
      {facts.length > 0 && <Heading names={facts.map(({ name }) => name)} shape={shape} />}
      <div
        ref={grid}
        role="list"
        className="relative"
        style={{ height: Math.max(lines.getTotalSize() - gap, 0) }}
        onKeyDown={onKeyDown}
      >
        {drawn &&
          lines.getVirtualItems().map((line) => (
            <div
              key={line.key}
              className="absolute inset-x-0 grid"
              style={{
                top: line.start - top,
                height: list ? lineHeight : undefined,
                gap,
                gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
              }}
            >
              {shown.slice(line.index * columns, (line.index + 1) * columns).map((item, column) => {
                const index = line.index * columns + column;
                return (
                  <Item
                    key={item.key}
                    item={item}
                    shape={shape}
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
    </div>
  );
}

interface Shown {
  item: TileItem;
  shape: keyof typeof SHAPES;
  index: number;
  reachable: boolean;
  onFocus(): void;
  onMenu(place: MenuPlace): void;
  onPress(event: PointerEvent): void;
}

// What a cover and a row have in common: it opens its page, and its menu under the mouse or a held finger.
function Opener({
  shown: { item, index, reachable, onFocus, onMenu, onPress },
  label,
  className,
  link,
  play,
  children,
}: {
  shown: Shown;
  label: string;
  className: string;
  link: { className: string; style?: CSSProperties };
  // The class of its Play button, and no button without one.
  play?: string;
  children: ReactNode;
}) {
  return (
    <div
      role="listitem"
      className={className}
      onPointerDown={onPress}
      onContextMenu={(event) => {
        event.preventDefault();
        onMenu({ x: event.clientX, y: event.clientY });
      }}
    >
      <Link
        to={item.to}
        data-tile={index}
        tabIndex={reachable ? 0 : -1}
        aria-label={label}
        onFocus={onFocus}
        draggable={false}
        {...link}
      >
        {children}
      </Link>
      {item.onPlay && play && (
        <button type="button" tabIndex={-1} aria-label={`Play ${item.title}`} onClick={item.onPlay} className={play}>
          <PlayIcon className="size-5" />
        </button>
      )}
    </div>
  );
}

function Tile(shown: Shown) {
  const { picture, title, detail } = shown.item;
  return (
    <Opener
      shown={shown}
      label={`${title}, ${detail}`}
      className="tile"
      link={{ className: "block rounded-lg" }}
      play="tile-play"
    >
      {picture}
      <span className="block truncate pt-2 font-medium">{title}</span>
      <span className="block truncate text-[13px] text-muted">{detail}</span>
    </Opener>
  );
}

const PICTURES = { square: "2rem", wide: "3.5rem" };
const rowColumns = (shape: keyof typeof SHAPES, facts: number) =>
  `${PICTURES[shape]} minmax(0, 5fr)${facts ? ` repeat(${facts}, minmax(0, 2fr))` : ""}`;

// For the eye alone: each row says its columns by name.
const Heading = ({ names, shape }: { names: string[]; shape: keyof typeof SHAPES }) => (
  <div aria-hidden="true" className="song-head" style={{ gridTemplateColumns: rowColumns(shape, names.length) }}>
    <span />
    <span>Name</span>
    {names.map((name) => (
      <span key={name} className="truncate">
        {name}
      </span>
    ))}
  </div>
);

function Row(shown: Shown) {
  const { picture, title, detail, facts: all = [] } = shown.item;
  const touch = useTouch();
  const facts = useCompact() ? [] : all;
  const known = facts.filter(({ value }) => value).map(({ name, value }) => `${name}: ${value}`);
  return (
    <Opener
      shown={shown}
      label={[title, ...(facts.length ? known : [detail])].join(", ")}
      className="tile-row"
      link={{
        className: "grid h-full items-center gap-3 rounded-md px-2",
        style: { gridTemplateColumns: rowColumns(shown.shape, facts.length) },
      }}
      // A finger opens the row, or holds it for the menu. Always there, Play would hide the cover.
      play={touch ? undefined : "tile-row-play"}
    >
      {picture}
      <span className="min-w-0 leading-snug">
        <span className="block truncate font-medium">{title}</span>
        {!facts.length && <span className="block truncate text-[13px] text-muted">{detail}</span>}
      </span>
      {facts.map(({ name, value }) => (
        <span key={name} className="truncate text-muted tabular-nums">
          {value}
        </span>
      ))}
    </Opener>
  );
}
