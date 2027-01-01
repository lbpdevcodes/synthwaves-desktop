import { expect, it } from "vitest";
import { day } from "../../src/words";

it("says a day, however the server wrote it", () => {
  expect(day("2026-12-01T12:00:00Z")).toBe("Dec 1, 2026");
  expect(day("2026-12-01 12:00:00.987654")).toBe("Dec 1, 2026");
  // In UTC too, so near midnight it is the same day as the other way of writing it, wherever this runs.
  for (const hour of ["01", "23"]) expect(day(`2026-12-01 ${hour}:30:00`)).toBe(day(`2026-12-01T${hour}:30:00Z`));
});

it("says nothing for no date, or one that makes no sense", () => {
  expect(day(null)).toBe("");
  expect(day("soon")).toBe("");
});
