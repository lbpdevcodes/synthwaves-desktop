import { describe, expect, it } from "vitest";
import type { Folder, Movie } from "../../src/library";
import { ANY, foldersFor, genresOf, moviesFor, pageOf, pagesShown, type Wanted } from "../../src/lists/videos";

const movie = (title: string, more: Partial<Movie> = {}): Movie => ({
  id: 1,
  title,
  year: null,
  duration: 6000,
  season: null,
  episode: null,
  folder_name: null,
  position: 0,
  finished: false,
  watched_at: null,
  cover_id: null,
  ...more,
});
const folder = (name: string, more: Partial<Folder> = {}): Folder => ({
  id: 1,
  name,
  kind: "show",
  videos_count: 3,
  cover_id: null,
  ...more,
});
const wanting = (more: Partial<Wanted>): Wanted => ({ ...ANY, ...more });
const titles = (movies: Movie[]) => movies.map(({ title }) => title);
const names = (folders: Folder[]) => folders.map((one) => one.name);

describe("which movies are shown", () => {
  const dune = movie("Dune", { genres: ["science fiction"], finished: true });
  const heat = movie("Heat", { genres: ["crime", "thriller"], position: 900 });
  const all = [dune, heat];

  it("is all of them to begin with", () => expect(titles(moviesFor(all, ANY, "title"))).toEqual(["Dune", "Heat"]));
  it("can be one genre", () => expect(titles(moviesFor(all, wanting({ genre: "crime" }), "title"))).toEqual(["Heat"]));
  it("can be what was watched, or wasn't to the end", () => {
    expect(titles(moviesFor(all, wanting({ watched: "yes" }), "title"))).toEqual(["Dune"]);
    expect(titles(moviesFor(all, wanting({ watched: "no" }), "title"))).toEqual(["Heat"]);
  });
  it("is none when only shows or collections are wanted", () => {
    expect(moviesFor(all, wanting({ kind: "show" }), "title")).toEqual([]);
    expect(moviesFor(all, wanting({ kind: "collection" }), "title")).toEqual([]);
    expect(moviesFor(all, wanting({ kind: "movie" }), "title")).toHaveLength(2);
  });
});

describe("the order of movies", () => {
  const all = [
    movie("Part 10", { year: 1999, added_at: "2026-01-02" }),
    movie("part 2", { year: null, added_at: "2026-01-03" }),
    movie("Alien", { year: 1999, added_at: "2026-01-01" }),
    movie("Zodiac", { year: 2007 }),
  ];
  it("by title reads numbers as numbers and takes no notice of case", () =>
    expect(titles(moviesFor(all, ANY, "title"))).toEqual(["Alien", "part 2", "Part 10", "Zodiac"]));
  it("by date added has the newest first, and unknown last", () =>
    expect(titles(moviesFor(all, ANY, "added"))).toEqual(["part 2", "Part 10", "Alien", "Zodiac"]));
  it("by year has the newest first, then goes by title, and unknown last", () =>
    expect(titles(moviesFor(all, ANY, "year"))).toEqual(["Zodiac", "Alien", "Part 10", "part 2"]));
});

describe("which folders are shown", () => {
  const all = [
    folder("Seen", { genres: ["comedy"], finished_count: 3 }),
    folder("Begun", { genres: ["drama"], finished_count: 1 }),
    folder("Trilogy", { kind: "collection", genres: ["drama"], finished_count: 0 }),
  ];
  it("can be shows or collections, and never movies", () => {
    expect(names(foldersFor(all, wanting({ kind: "show" })))).toEqual(["Seen", "Begun"]);
    expect(names(foldersFor(all, wanting({ kind: "collection" })))).toEqual(["Trilogy"]);
    expect(foldersFor(all, wanting({ kind: "movie" }))).toEqual([]);
  });
  it("can be those holding a genre", () =>
    expect(names(foldersFor(all, wanting({ genre: "drama" })))).toEqual(["Begun", "Trilogy"]));
  it("counts one as watched once all of it is", () => {
    expect(names(foldersFor(all, wanting({ watched: "yes" })))).toEqual(["Seen"]);
    expect(names(foldersFor(all, wanting({ watched: "no" })))).toEqual(["Begun", "Trilogy"]);
  });
});

describe("a folder whose server doesn't say what was watched", () => {
  it("is neither watched nor not", () => {
    expect(foldersFor([folder("Unknown")], ANY)).toHaveLength(1);
    expect(foldersFor([folder("Unknown")], wanting({ watched: "yes" }))).toEqual([]);
    expect(foldersFor([folder("Unknown")], wanting({ watched: "no" }))).toEqual([]);
  });
});

describe("the genres to choose from", () => {
  it("are those of movies and folders, once each, A to Z", () =>
    expect(
      genresOf([folder("A", { genres: ["drama", "comedy"] })], [movie("B", { genres: ["drama", "action"] })]),
    ).toEqual(["action", "comedy", "drama"]));
  it("are none from a server that doesn't say", () => expect(genresOf([folder("A")], [movie("B")])).toEqual([]));
});

describe("pages", () => {
  const items = Array.from({ length: 100 }, (_, index) => index + 1);
  it("hold 48 each, and say which they are", () => {
    expect(pageOf(items, 1)).toMatchObject({ page: 1, pages: 3, from: 1, to: 48, total: 100 });
    expect(pageOf(items, 3)).toMatchObject({ page: 3, from: 97, to: 100, items: [97, 98, 99, 100] });
  });
  it("past either end are the last and the first", () => {
    expect(pageOf(items, 99).page).toBe(3);
    expect(pageOf(items, 0).page).toBe(1);
    expect(pageOf(items, NaN).page).toBe(1);
    expect(pageOf([], 2)).toMatchObject({ page: 1, pages: 1, items: [] });
  });
  it("are all named when few, and else the first, the last and those around", () => {
    expect(pagesShown(2, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(pagesShown(10, 20)).toEqual([1, null, 9, 10, 11, null, 20]);
    expect(pagesShown(1, 20)).toEqual([1, 2, 3, null, 20]);
    expect(pagesShown(3, 20)).toEqual([1, 2, 3, 4, null, 20]);
    expect(pagesShown(20, 20)).toEqual([1, null, 18, 19, 20]);
  });
});
