import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";

export interface MenuItem {
  name: string;
  onPick(): void;
  // For a choice between things: whether this is the one.
  on?: boolean;
  // The same thing from the keyboard.
  keys?: string;
  // Starts a new group.
  apart?: boolean;
}

export interface MenuPlace {
  x: number;
  y: number;
  // Whether it ends at `y`, for a button at the foot of the window.
  above?: boolean;
}

const EDGE = 8;

// A menu where the mouse was. It has the focus until it closes.
export function Menu({ items, place, onClose }: { items: MenuItem[]; place: MenuPlace; onClose(): void }) {
  const menu = useRef<HTMLDivElement>(null);
  const [{ x, y }, setPlace] = useState(place);

  useLayoutEffect(() => {
    const { width, height } = menu.current!.getBoundingClientRect();
    setPlace({
      x: Math.max(EDGE, Math.min(place.x, window.innerWidth - width - EDGE)),
      y: Math.max(EDGE, Math.min(place.above ? place.y - height - EDGE : place.y, window.innerHeight - height - EDGE)),
    });
    const chosen = menu.current!.querySelector<HTMLElement>("[aria-checked=true]");
    (chosen ?? menu.current!.querySelector("button"))?.focus({ preventScroll: true });
  }, [place]);

  const latest = useRef(onClose);
  latest.current = onClose;
  useEffect(() => {
    const close = () => latest.current();
    const elsewhere = (event: Event) => !menu.current?.contains(event.target as Node) && close();
    window.addEventListener("pointerdown", elsewhere, true);
    window.addEventListener("wheel", elsewhere, true);
    window.addEventListener("blur", close);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("pointerdown", elsewhere, true);
      window.removeEventListener("wheel", elsewhere, true);
      window.removeEventListener("blur", close);
      window.removeEventListener("resize", close);
    };
  }, []);

  const onKeyDown = (event: KeyboardEvent) => {
    const all = [...menu.current!.querySelectorAll<HTMLElement>("button")];
    const at = all.indexOf(document.activeElement as HTMLElement);
    const moves: Record<string, () => void> = {
      ArrowDown: () => all[(at + 1) % all.length]?.focus(),
      ArrowUp: () => all.at(at < 1 ? -1 : at - 1)?.focus(),
      Home: () => all[0]?.focus(),
      End: () => all.at(-1)?.focus(),
      Enter: () => all[at]?.click(),
      " ": () => all[at]?.click(),
      Escape: onClose,
      Tab: onClose,
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    event.stopPropagation();
    move();
  };

  // On the body, since a table is a container and would hold it in.
  return createPortal(
    <div
      ref={menu}
      role="menu"
      className="menu"
      style={{ left: x, top: y }}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}
    >
      {items.map(({ name, onPick, on, keys, apart }) => (
        <button
          key={name}
          type="button"
          role={on === undefined ? "menuitem" : "menuitemradio"}
          aria-checked={on}
          tabIndex={-1}
          className={apart ? "menu-apart" : undefined}
          onMouseEnter={(event) => event.currentTarget.focus({ preventScroll: true })}
          onClick={() => {
            onClose();
            onPick();
          }}
        >
          {name}
          {keys && <kbd aria-hidden="true">{keys}</kbd>}
        </button>
      ))}
    </div>,
    document.body,
  );
}
