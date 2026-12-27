import { describe, expect, it } from "vitest";
import { changesIn, genresIn } from "../../src/editing/drafts";

const RULES = { needed: { title: "a song needs a title" }, whole: { year: "The year" } };
const before = { title: "Tone", year: "1984", lyrics: "" };

describe("what an edit sends", () => {
  it("is only what changed, trimmed", () => {
    expect(changesIn(before, { ...before, title: " New " }, RULES)).toEqual({ title: "New" });
    expect(changesIn(before, { ...before, title: "Tone " }, RULES)).toEqual({});
  });
  it("is a number for a number, and nothing for a field that was emptied", () => {
    expect(changesIn(before, { ...before, year: "1985" }, RULES)).toEqual({ year: 1985 });
    expect(changesIn(before, { ...before, year: " " }, RULES)).toEqual({ year: null });
  });
  it("is refused without a name, or with half a number", () => {
    expect(() => changesIn(before, { ...before, title: " " }, RULES)).toThrow(
      expect.objectContaining({ kind: "invalid", why: "a song needs a title" }),
    );
    expect(() => changesIn(before, { ...before, year: "3x" }, RULES)).toThrow(
      expect.objectContaining({ why: "The year must be a whole number" }),
    );
  });
});

it("genres are parted by commas, in lower case, each once", () => {
  expect(genresIn(" Synthwave, dark  wave,,synthwave ")).toEqual(["synthwave", "dark  wave"]);
});
