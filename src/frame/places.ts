import { createContext, useContext, useLayoutEffect, useState } from "react";
import { useLocation, useNavigationType } from "react-router";

// Where things stood on each page opened, by its place in the history, so that Back finds them there.
export class Places {
  readonly scrolled = new Map<string, number>();
  readonly kept = new Map<string, unknown>();
}

const PlacesContext = createContext(new Places());

// One for each sign-in, since every history starts with the same key.
export const PlacesProvider = PlacesContext.Provider;

// How many pages of this sign-in lie behind the one shown. The router numbers each it opens.
export const pageNumber = () => (window.history.state as { idx?: number } | null)?.idx ?? 0;

// A page gone back to opens where it was left. A new one has a scroller of its own, still at its top.
export function useScrollPlace(page: HTMLElement | null) {
  const { key } = useLocation();
  const type = useNavigationType();
  const { scrolled } = useContext(PlacesContext);
  useLayoutEffect(() => {
    if (!page) return;
    if (type === "POP") page.scrollTop = scrolled.get(key) ?? 0;
    // The next page of the same list has the same scroller.
    else if (type === "PUSH") page.scrollTop = 0;
    const keep = () => void scrolled.set(key, page.scrollTop);
    page.addEventListener("scroll", keep);
    return () => page.removeEventListener("scroll", keep);
  }, [page, key, type, scrolled]);
}

// Something about a page's main list that Back finds again: its chosen rows, its order. The other lists
// on a page forget.
export function useKeptHere<T>(name: string, main: boolean, first: T) {
  const place = `${useLocation().key} ${name}`;
  const { kept } = useContext(PlacesContext);
  const [value, setValue] = useState(() => (main && kept.has(place) ? (kept.get(place) as T) : first));
  const keep = (next: T) => {
    if (main) kept.set(place, next);
    setValue(next);
  };
  return [value, keep] as const;
}
