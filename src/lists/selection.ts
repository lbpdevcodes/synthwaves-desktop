// The rows chosen in a list: `at` is the one the arrows move from, `from` where a Shift stretch began.
export interface Selection {
  rows: ReadonlySet<number>;
  from: number;
  at: number;
}

export const NONE: Selection = { rows: new Set(), from: 0, at: -1 };

const stretch = (a: number, b: number) =>
  Array.from({ length: Math.abs(a - b) + 1 }, (_, index) => Math.min(a, b) + index);

export const only = (row: number): Selection => ({ rows: new Set([row]), from: row, at: row });

export const extendTo = ({ from }: Selection, row: number): Selection => ({
  rows: new Set(stretch(from, row)),
  from,
  at: row,
});

export function toggled({ rows }: Selection, row: number): Selection {
  const next = new Set(rows);
  if (!next.delete(row)) next.add(row);
  return { rows: next, from: row, at: row };
}

export const all = (selection: Selection, count: number): Selection => ({
  ...selection,
  rows: new Set(Array.from({ length: count }, (_, row) => row)),
});

// The same rows after the list was put in another order.
export const moved = ({ rows, from, at }: Selection, to: (row: number) => number): Selection => ({
  rows: new Set([...rows].map(to)),
  from: to(from),
  at: at < 0 ? at : to(at),
});

// A list read again can be shorter.
export const clamped = ({ rows, from, at }: Selection, count: number): Selection => ({
  rows: new Set([...rows].filter((row) => row < count)),
  from: Math.min(from, Math.max(count - 1, 0)),
  at: Math.min(at, count - 1),
});
