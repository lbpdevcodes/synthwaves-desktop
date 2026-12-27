// What a form holds: each field as typed, by the name the server has for it.
export type Draft = Record<string, string>;
export type Changes = Record<string, string | number | null>;

export interface Rules {
  // Fields that can't be empty, and what to say when one is. The server would keep the old value
  // and call it saved.
  needed: Record<string, string>;
  // Fields that hold a whole number, and what they are called.
  whole?: Record<string, string>;
}

// An edit turned down here, in the words the form shows.
export const refused = (why: string) => ({ kind: "invalid", why });

// Only the fields that changed. A song's artist sent back as it was is no harmless thing: the server
// would move a guest's song to an album of the guest's own.
export function changesIn(before: Draft, now: Draft, { needed, whole = {} }: Rules): Changes {
  const changes: Changes = {};
  for (const [field, typed] of Object.entries(now)) {
    const value = typed.trim();
    if (!value && needed[field]) throw refused(needed[field]);
    if (whole[field] && !/^\d{0,9}$/.test(value)) throw refused(`${whole[field]} must be a whole number`);
    if (value === before[field]!.trim()) continue;
    changes[field] = value === "" ? null : whole[field] ? Number(value) : value;
  }
  return changes;
}

// Genres as typed, parted by commas, as the server keeps them.
export const genresIn = (typed: string): string[] => [
  ...new Set(
    typed
      .split(",")
      .map((name) => name.trim().toLowerCase())
      .filter(Boolean),
  ),
];
