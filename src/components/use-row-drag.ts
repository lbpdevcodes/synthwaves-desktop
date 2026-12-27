import { useEffect, useRef, useState, type RefObject } from "react";

// Less than this is a click with a shaky hand.
const SLACK = 4;
const EDGE = 36;
const PACE = 12;

// Dragging rows to another place in their list, by the mouse alone: an HTML drag would need the web view's
// leave, and each system gives it differently. `line` is the place they would go to.
export function useRowDrag({
  body,
  scroller,
  height,
  count,
  onDrop,
}: {
  body: RefObject<HTMLElement | null>;
  scroller: HTMLElement | null;
  height: number;
  count: number;
  onDrop(place: number): void;
}) {
  const [line, setLine] = useState<number | null>(null);
  const end = useRef<(() => void) | null>(null);
  const drop = useRef(onDrop);
  drop.current = onDrop;
  useEffect(() => () => end.current?.(), []);

  // `onClick` is for a press that ends where it began.
  const start = (from: number, onClick: () => void) => {
    let place: number | null = null;
    let y = from;
    let frame = 0;
    const aim = () => {
      const { top } = body.current!.getBoundingClientRect();
      place = Math.min(Math.max(Math.round((y - top) / height), 0), count);
      setLine(place);
    };
    // Held near the top or bottom, the list goes on under the mouse.
    const roll = () => {
      const { top, bottom } = scroller!.getBoundingClientRect();
      const by = y < top + EDGE ? -PACE : y > bottom - EDGE ? PACE : 0;
      if (by) {
        scroller!.scrollTop += by;
        aim();
      }
      frame = requestAnimationFrame(roll);
    };
    const onMove = (event: MouseEvent) => {
      // It came up where nobody heard it, outside the window.
      if (!event.buttons) return end.current?.();
      y = event.clientY;
      if (place === null && Math.abs(y - from) < SLACK) return;
      if (place === null && scroller) frame = requestAnimationFrame(roll);
      aim();
    };
    const onUp = () => {
      const at = place;
      end.current?.();
      if (at === null) return onClick();
      // The link it began on would take this for a click.
      const swallow = (event: Event) => {
        event.preventDefault();
        event.stopPropagation();
      };
      window.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", swallow, { capture: true }));
      drop.current(at);
    };
    const giveUp = () => end.current?.();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || place === null) return;
      event.preventDefault();
      event.stopPropagation();
      end.current?.();
    };
    end.current = () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("blur", giveUp);
      end.current = null;
      setLine(null);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("blur", giveUp);
  };
  return { line, start };
}
