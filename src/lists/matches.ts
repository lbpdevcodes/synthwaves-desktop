import { plain } from "./letters";

const split = (text: string) => plain(text).split(/\s+/).filter(Boolean);

// The things whose names have every typed word at the start of one of theirs. Those that have the first
// typed word earliest come first, and otherwise they keep their order.
export function matches<T>(things: T[], typed: string, nameOf: (thing: T) => string): T[] {
  const wanted = split(typed);
  if (!wanted.length) return [];
  return things
    .flatMap((thing) => {
      const words = split(nameOf(thing));
      const places = wanted.map((want) => words.findIndex((word) => word.startsWith(want)));
      return places.includes(-1) ? [] : [{ thing, place: places[0]! }];
    })
    .sort((a, b) => a.place - b.place)
    .map(({ thing }) => thing);
}
