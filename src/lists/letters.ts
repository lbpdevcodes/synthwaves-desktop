// A name as somebody types it: no case, no accents.
export const plain = (name: string) => name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

// Where the next name starting with the letters is, going round at the end. One letter moves on from
// the row chosen; more of them stay on it while it still fits.
export function findByLetters(names: string[], letters: string, from: number): number | null {
  const wanted = plain(letters);
  const first = [...wanted].length > 1 ? 0 : 1;
  for (let step = first; step < names.length + first; step++) {
    const index = (from + step) % names.length;
    if (plain(names[index]!).startsWith(wanted)) return index;
  }
  return null;
}
