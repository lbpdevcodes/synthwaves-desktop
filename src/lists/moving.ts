// The order of the rows after some of them move to stand before the row at `place`, which can be one past
// the last. Each number is a row's old place.
export function movedTo(count: number, rows: ReadonlySet<number>, place: number): number[] {
  const all = Array.from({ length: count }, (_, row) => row);
  const staying = (row: number) => !rows.has(row);
  return [
    ...all.slice(0, place).filter(staying),
    ...all.filter((row) => rows.has(row)),
    ...all.slice(place).filter(staying),
  ];
}

// Where they go one step up or down. Rows apart from one another come together.
export function placeAfterStep(count: number, rows: ReadonlySet<number>, step: 1 | -1): number {
  const [first, last] = [Math.min(...rows), Math.max(...rows)];
  return step < 0 ? Math.max(first - 1, 0) : Math.min(last + 2, count);
}
