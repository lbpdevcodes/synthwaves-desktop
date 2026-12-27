import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeServer } from "../../scenes/fake";
import { App } from "../../src/app";
import { ServerProvider } from "../../src/lib/context";
import type { Server } from "../../src/lib/server";
import type { Videos } from "../../src/library";

const { click } = userEvent;
const button = (name: string | RegExp) => screen.findByRole("button", { name });
const heading = (name: string) => screen.queryByRole("heading", { name, level: 2 });
const pages = () => screen.queryByRole("navigation", { name: "Pages" });
const pick = async (menu: RegExp, choice: string) => {
  await click(await button(menu));
  await click(screen.getByRole("menuitemradio", { name: choice }));
};

async function open(path = "/videos", server: Server = fakeServer()) {
  window.location.hash = path;
  render(
    <ServerProvider value={server}>
      <App />
    </ServerProvider>,
  );
  await screen.findByRole("radio", { name: "All" });
}
// One that says nothing of genres and dates, as before SYN-214.
const olderServer = (): Server => {
  const server = fakeServer();
  const read = async (path: string) => {
    const answer = await server.read(path);
    if (path !== "/web/videos") return answer;
    const { continuing, folders, movies } = answer as Videos;
    const quiet = { genres: undefined, finished_count: undefined, added_at: undefined };
    return {
      continuing,
      folders: folders.map((folder) => ({ ...folder, ...quiet })),
      movies: movies.map((movie) => ({ ...movie, ...quiet })),
    };
  };
  return { ...server, read: read as Server["read"] };
};

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(800);
  Element.prototype.scrollTo = () => undefined;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the videos page's filters", () => {
  it("show one kind at a time", async () => {
    await open();
    expect(heading("Shows and collections")).toBeTruthy();
    await click(screen.getByRole("radio", { name: "Movies" }));
    expect(heading("Shows and collections")).toBeNull();
    expect(heading("Movies")).toBeTruthy();
    await click(screen.getByRole("radio", { name: "Shows" }));
    expect(heading("Shows")).toBeTruthy();
    expect(heading("Movies")).toBeNull();
  });
  it("show one genre, and are kept in the address", async () => {
    await open();
    await pick(/^Genre/, "Science Fiction");
    expect(await button("Genre: Science Fiction")).toBeTruthy();
    expect(window.location.hash).toContain("genre=science+fiction");
  });
  it("say so when nothing matches, and can be cleared", async () => {
    await open("/videos?kind=show&watched=yes");
    await click(await button("Clear filters"));
    expect(heading("Shows and collections")).toBeTruthy();
    expect(window.location.hash).toBe("#/videos");
  });
  it("leave out what a server doesn't say", async () => {
    await open("/videos", olderServer());
    expect(screen.queryByRole("button", { name: /^Genre/ })).toBeNull();
    await click(await button(/^Sort/));
    expect(screen.getAllByRole("menuitemradio").map((item) => item.textContent)).toEqual(["Title", "Year"]);
  });
});

describe("the order of the movies", () => {
  it("is remembered the next time", async () => {
    await open();
    await pick(/^Sort/, "Year");
    cleanup();
    await open();
    expect(await button("Sort: Year")).toBeTruthy();
  });
});

describe("sorting from a later page", () => {
  it("goes to the first, and is no step for Back", async () => {
    await open("/videos?page=2");
    const steps = window.history.length;
    await pick(/^Sort/, "Year");
    expect(await screen.findByText(/^1–48 of/)).toBeTruthy();
    expect(window.history.length).toBe(steps);
  });
});

describe("the pages of movies", () => {
  it("turn, starting at the top, and Back turns them back", async () => {
    await open();
    const main = screen.getByRole("main");
    expect(within(pages()!).getByText(/^1–48 of/)).toBeTruthy();
    main.scrollTop = 900;
    main.dispatchEvent(new Event("scroll"));
    await click(within(pages()!).getByRole("button", { name: "Next page" }));
    expect(await screen.findByText(/^49–/)).toBeTruthy();
    expect(main.scrollTop).toBe(0);
    expect(heading("Shows and collections")).toBeNull();
    expect(document.activeElement).toBe(heading("Movies"));
    await click(screen.getByRole("button", { name: /^Back/ }));
    expect(await screen.findByText(/^1–48 of/)).toBeTruthy();
    expect(main.scrollTop).toBe(900);
  });
  it("start again from the first when a filter changes", async () => {
    await open("/videos?page=2");
    await click(screen.getByRole("radio", { name: "Movies" }));
    expect(window.location.hash).toBe("#/videos?kind=movie");
  });
  it("are not there when one is enough", async () => {
    await open("/videos?kind=show");
    expect(pages()).toBeNull();
  });
  it("say which is shown", async () => {
    await open("/videos?page=2");
    await act(async () => undefined);
    expect(within(pages()!).getByRole("button", { name: "Page 2" }).getAttribute("aria-current")).toBe("page");
  });
});
