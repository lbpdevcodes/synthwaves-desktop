import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeServer } from "../../scenes/fake";
import { App } from "../../src/app";
import { ServerProvider } from "../../src/lib/context";

const open = async (path: string, title: string) => {
  window.location.hash = path;
  render(
    <StrictMode>
      <ServerProvider value={fakeServer()}>
        <App />
      </ServerProvider>
    </StrictMode>,
  );
  await screen.findByRole("heading", { name: title, level: 1 });
};
const choose = async (view: "Grid" | "List") => userEvent.click(await screen.findByRole("radio", { name: view }));
const link = (name: string | RegExp) => screen.findByRole("link", { name });

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(800);
  Element.prototype.scrollTo = () => undefined;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the list view", () => {
  it("shows an album's artist, year, songs and date in columns", async () => {
    await open("/albums", "Albums");
    await choose("List");
    const album = await link(/^Test Tones, Artist: The Midnight Drive, Year: 1984, Songs: 2, Added: \w{3} \d+, 202\d$/);
    expect(within(album).getByText("1984")).toBeTruthy();
    expect(screen.getByText("Added")).toBeTruthy();
  });
  it("shows an artist's songs", async () => {
    await open("/artists", "Artists");
    await choose("List");
    expect(await link(/^The Midnight Drive, Songs: \d+$/)).toBeTruthy();
  });
  it("shows a playlist's songs and when it was last played, if it was", async () => {
    await open("/playlists", "Playlists");
    await choose("List");
    expect(await link(/^Night driving, Songs: 120, Last played: Dec \d+, 2026$/)).toBeTruthy();
    expect(await link("Favorites, Songs: 1")).toBeTruthy();
  });
  it("shows a movie's year, length and how much was watched, and a show's episodes", async () => {
    await open("/videos", "Videos");
    await choose("List");
    expect(await link("Signal Lost, Videos: 3 episodes")).toBeTruthy();
    expect(await link("Chrome Harbour, Length: 1 hr 30 min, Watched: Watched")).toBeTruthy();
    expect(await link("Midnight Highway, Year: 1981, Length: 1 hr 31 min")).toBeTruthy();
  });
});

describe("the choice of view", () => {
  const isList = async () => (await screen.findByRole<HTMLInputElement>("radio", { name: "List" })).checked;

  it("is one for every page", async () => {
    await open("/albums", "Albums");
    await choose("List");
    await userEvent.click(
      within(screen.getByRole("navigation", { name: "Library" })).getByRole("link", { name: "Artists" }),
    );
    await screen.findByRole("heading", { name: "Artists", level: 1 });
    expect(await isList()).toBe(true);
  });
  it("is still there when the app opens again", async () => {
    await open("/playlists", "Playlists");
    await choose("List");
    cleanup();
    await open("/videos", "Videos");
    expect(await isList()).toBe(true);
  });
});

describe("a row in the list", () => {
  const focused = () => document.activeElement?.getAttribute("aria-label")?.split(",")[0];
  const first = async () => (await link(/^Test Tones, /)).focus();

  it("is one below the other, with nothing between", async () => {
    await open("/albums", "Albums");
    await choose("List");
    await link(/^Test Tones, /);
    const tops = [...document.querySelectorAll<HTMLElement>("[data-tile]")].map((row) =>
      parseFloat(row.parentElement!.parentElement!.style.top),
    );
    expect(tops.length).toBeGreaterThan(3);
    expect(tops).toEqual(tops.map((_, index) => index * 44));
  });
  it("is reached by the arrows up and down alone", async () => {
    await open("/albums", "Albums");
    await choose("List");
    await first();
    await userEvent.keyboard("{ArrowDown}");
    expect(focused()).toBe("Short Tones");
    await userEvent.keyboard("{ArrowRight}{ArrowLeft}{ArrowLeft}");
    expect(focused()).toBe("Short Tones");
    await userEvent.keyboard("{ArrowUp}");
    expect(focused()).toBe("Test Tones");
  });
  it("opens its menu by a right click, and its page by a click", async () => {
    await open("/albums", "Albums");
    await choose("List");
    await userEvent.pointer({ keys: "[MouseRight]", target: await link(/^Test Tones, /) });
    expect(screen.getByRole("menu")).toBeTruthy();
    await userEvent.keyboard("{Escape}");
    await userEvent.click(await link(/^Test Tones, /));
    expect(window.location.hash).toBe("#/albums/1");
  });
  it("is found again by Back", async () => {
    await open("/albums", "Albums");
    await choose("List");
    await userEvent.click(await link(/^Short Tones, /));
    await screen.findByRole("heading", { name: "Short Tones", level: 1 });
    await userEvent.click(screen.getByRole("button", { name: /^Back/ }));
    await link(/^Short Tones, /);
    expect(focused()).toBe("Short Tones");
  });
  it("says one line of detail in a small window, under no column names", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("width"),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    await open("/albums", "Albums");
    await choose("List");
    expect(await link("Test Tones, The Midnight Drive")).toBeTruthy();
    expect(screen.queryByText("Added")).toBeNull();
  });
});

it("leaves the shelves as covers", async () => {
  await open("/playlists", "Playlists");
  await choose("List");
  cleanup();
  await open("/", "Home");
  expect(await link("Night driving, 120 songs")).toBeTruthy();
});
