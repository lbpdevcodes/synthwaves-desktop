import { createContext, useContext, useLayoutEffect, useState, type RefObject } from "react";

// The part of the window a page scrolls in, which its long lists need to know. The element itself, not a
// ref: a list is on the page before the ref around it is filled.
const Scroller = createContext<HTMLElement | null>(null);

export const ScrollerProvider = Scroller.Provider;
export const useScroller = () => useContext(Scroller);

// Where a list starts below the top of what scrolls, and how wide it is.
export function useListPlace(list: RefObject<HTMLElement | null>) {
  const scroller = useScroller();
  const [place, setPlace] = useState({ top: 0, width: 0 });
  useLayoutEffect(() => {
    const measure = () => {
      const [element, around] = [list.current, scroller];
      if (!element || !around) return;
      const top = element.getBoundingClientRect().top - around.getBoundingClientRect().top + around.scrollTop;
      const width = element.clientWidth;
      setPlace((now) => (now.top === top && now.width === width ? now : { top, width }));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(measure);
    for (const element of [list.current, scroller]) if (element) watch.observe(element);
    return () => watch.disconnect();
  }, [list, scroller]);
  return { ...place, scroller };
}
