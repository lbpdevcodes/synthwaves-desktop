import { useEffect, useRef, type PointerEvent } from "react";
import type { MenuPlace } from "./menu";

const HELD = 500;
// More than this is a finger on its way somewhere.
const SLACK = 10;

// A finger held on one thing of a list, which is what a right click is to a mouse.
export function useLongPress<T>(onHeld: (what: T, place: MenuPlace) => void) {
  const end = useRef<(() => void) | null>(null);
  const latest = useRef(onHeld);
  latest.current = onHeld;
  useEffect(() => () => end.current?.(), []);

  return (event: PointerEvent, what: T) => {
    if (event.pointerType !== "touch") return;
    end.current?.();
    const { clientX: x, clientY: y } = event;
    let held = false;
    const timer = setTimeout(() => {
      held = true;
      latest.current(what, { x, y });
    }, HELD);
    const onMove = (move: globalThis.PointerEvent) => {
      if (!held && Math.hypot(move.clientX - x, move.clientY - y) > SLACK) end.current?.();
    };
    const onUp = () => {
      if (held) swallowClick();
      end.current?.();
    };
    const giveUp = () => end.current?.();
    end.current = () => {
      clearTimeout(timer);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", giveUp);
      end.current = null;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    // The list began to scroll.
    window.addEventListener("pointercancel", giveUp);
  };
}

// What the press began on would take its end for a click.
export function swallowClick() {
  const swallow = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener("click", swallow, { capture: true, once: true });
  setTimeout(() => window.removeEventListener("click", swallow, { capture: true }));
}
