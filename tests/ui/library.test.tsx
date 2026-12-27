import { StrictMode } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeServer } from "../../scenes/fake";
import { App } from "../../src/app";
import { ServerProvider } from "../../src/lib/context";
import type { Server } from "../../src/lib/server";

const at = async (path: string, different: Partial<Server> = {}) => {
  window.location.hash = path;
  render(
    <StrictMode>
      <ServerProvider value={fakeServer(different)}>
        <App />
      </ServerProvider>
    </StrictMode>,
  );
  return screen.findByRole("grid");
};
const keys = (typed: string) => userEvent.keyboard(typed);
const title = (row: Element) => row.querySelector("[data-title]")!.textContent!;
const shown = (table: HTMLElement) => [...table.querySelectorAll("[data-title]")].map((cell) => cell.textContent);
const chosen = (table: HTMLElement) => [...table.querySelectorAll("[aria-selected=true]")].map(title);
const row = (table: HTMLElement, name: string) => within(table).getByText(name);
const queued = () =>
  (JSON.parse(localStorage.getItem("synthwaves.queue")!).tracks as { title: string }[]).map((t) => t.title);
const heading = (name: string | RegExp) => screen.findByRole("heading", { name, level: 1 });

beforeEach(() => {
  localStorage.clear();
  window.location.hash = "";
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(800);
  Element.prototype.scrollTo = () => undefined;
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockReturnValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("a table's columns", () => {
  it("sort by a click, say so, and play in the order shown", async () => {
    const table = await at("/playlists/1");
    const own = shown(table);
    const name = within(table).getByRole("columnheader", { name: "Title" });
    await userEvent.click(within(name).getByRole("button"));
    expect(name.getAttribute("aria-sort")).toBe("ascending");
    expect(shown(table)[0]).toBe("Cassette Sunset 2, part 1");
    await userEvent.dblClick(row(table, shown(table)[0]!));
    expect(queued().slice(0, 2)).toEqual(shown(table).slice(0, 2));
    await userEvent.click(within(name).getByRole("button"));
    await userEvent.click(within(name).getByRole("button"));
    expect(name.getAttribute("aria-sort")).toBe("none");
    expect(shown(table)).toEqual(own);
  });
  it("keep the chosen song chosen as it moves", async () => {
    const table = await at("/playlists/1");
    await userEvent.click(row(table, "Second Tone"));
    await userEvent.click(within(table).getByRole("button", { name: "Time" }));
    expect(chosen(table)).toEqual(["Second Tone"]);
  });
  it("are still sorted on coming back", async () => {
    await at("/playlists/1");
    await userEvent.click(screen.getByRole("button", { name: "Title" }));
    await keys("{Control>}4{/Control}");
    await heading("Albums");
    await keys("{Control>}[[{/Control}");
    const header = within(await screen.findByRole("grid")).getByRole("columnheader", { name: "Title" });
    expect(header.getAttribute("aria-sort")).toBe("ascending");
  });
  it("don't sort an album", async () => {
    expect(within(await at("/albums/1")).queryByRole("columnheader")).toBeNull();
  });
});

describe("choosing several songs", () => {
  it("takes a stretch with Shift and single ones with Control", async () => {
    const table = await at("/albums/2");
    await userEvent.click(row(table, "Short One"));
    await keys("{Shift>}");
    fireEvent.mouseDown(row(table, "Short Three"), { shiftKey: true });
    expect(chosen(table)).toEqual(["Short One", "Short Two", "Short Three"]);
    fireEvent.mouseDown(row(table, "Short Two"), { ctrlKey: true });
    expect(chosen(table)).toEqual(["Short One", "Short Three"]);
  });
  it("chooses, and goes nowhere, when a key is held over an artist's name", async () => {
    const table = await at("/albums/2");
    await userEvent.click(row(table, "Short One"));
    const artist = within(table).getAllByRole("link", { name: "Neon Harbour" })[1]!;
    fireEvent.mouseDown(artist, { ctrlKey: true });
    expect(fireEvent.click(artist, { ctrlKey: true })).toBe(false);
    expect(chosen(table)).toEqual(["Short One", "Short Two"]);
    expect(window.location.hash).toBe("#/albums/2");
  });
  it("keeps the arrows working after a click on an artist's name", async () => {
    const table = await at("/albums/2");
    const artist = within(table).getAllByRole("link", { name: "Neon Harbour" })[1]!;
    await userEvent.pointer({ keys: "[MouseRight]", target: artist });
    await keys("{Escape}{Shift>}");
    await userEvent.pointer({ keys: "[MouseLeft>]", target: artist });
    expect(document.activeElement).toBe(table);
  });
  it("works from the keys", async () => {
    const table = await at("/albums/2");
    await keys("{Shift>}{ArrowDown}{/Shift}");
    expect(chosen(table)).toEqual(["Short One", "Short Two"]);
    await keys("{Control>}a{/Control}");
    expect(chosen(table)).toHaveLength(3);
    await keys("{ArrowUp}");
    expect(chosen(table)).toHaveLength(1);
  });
  it("goes to the song whose first letters are typed, a space among them", async () => {
    const table = await at("/playlists/1");
    await keys("short t");
    expect(chosen(table)).toEqual(["Short Two"]);
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
  });
});

describe("a song's menu", () => {
  const menuOn = async (table: HTMLElement, name: string) => {
    fireEvent.contextMenu(row(table, name), { clientX: 50, clientY: 50 });
    return screen.findByRole("menu");
  };
  const pick = (name: string) => userEvent.click(screen.getByRole("menuitem", { name }));

  it("adds every chosen song to play next, or last", async () => {
    const table = await at("/albums/2");
    await keys("{Enter}{Shift>}{ArrowDown}{/Shift}");
    await menuOn(table, "Short Two");
    expect(chosen(table)).toEqual(["Short One", "Short Two"]);
    await pick("Play next");
    expect(queued()).toEqual(["Short One", "Short One", "Short Two", "Short Two", "Short Three"]);
    await menuOn(table, "Short Three");
    expect(chosen(table)).toEqual(["Short Three"]);
    await pick("Add to queue");
    expect(queued().at(-1)).toBe("Short Three");
    expect(queued()).toHaveLength(6);
  });
  it("goes to the song's album and artist", async () => {
    await menuOn(await at("/playlists/1"), "Short Two");
    await pick("Go to album");
    expect(await heading("Short Tones")).toBeTruthy();
    await menuOn(await screen.findByRole("grid"), "Short Two");
    await pick("Go to artist");
    expect(await heading("Neon Harbour")).toBeTruthy();
  });
  it("offers no single album for songs from several", async () => {
    const table = await at("/playlists/1");
    await keys("{Control>}a{/Control}");
    await menuOn(table, "Short Two");
    expect(screen.queryByRole("menuitem", { name: "Go to album" })).toBeNull();
    expect(screen.getByRole("menuitem", { name: "Play next" })).toBeTruthy();
  });
  it("makes favorites of all of them", async () => {
    const change = vi.fn(async () => undefined);
    const table = await at("/albums/2", { change });
    await keys("{Shift>}{ArrowDown}{/Shift}");
    await menuOn(table, "Short One");
    await pick("Add to Favorites");
    await vi.waitFor(() =>
      expect(change.mock.calls).toEqual([
        ["PUT", "/web/favorites/3"],
        ["PUT", "/web/favorites/4"],
      ]),
    );
  });
  it("opens and works from the keyboard, and gives the focus back", async () => {
    const table = await at("/albums/2");
    await keys("{Enter}{ArrowDown}{Shift>}{F10}{/Shift}");
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Play" }));
    await keys("{ArrowDown}");
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Play next" }));
    await keys("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(table);
    await keys("{Shift>}{F10}{/Shift}{ArrowDown}{Enter}");
    expect(queued()).toEqual(["Short One", "Short Two", "Short Two", "Short Three"]);
  });
  it("closes on a click elsewhere", async () => {
    await menuOn(await at("/albums/2"), "Short One");
    await userEvent.click(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
  });
});

describe("jumping to anything", () => {
  const jump = async (words: string) => {
    await keys("{Control>}k{/Control}");
    await keys(words);
  };

  it("finds a page by its name, and closes behind itself", async () => {
    await at("/albums/1");
    await jump("vid");
    await screen.findByRole("option", { name: /^Videos/ });
    await keys("{Enter}");
    expect(await heading("Videos")).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Go to" })).toBeNull();
  });
  it("finds playlists, artists and albums, and moves with the arrows", async () => {
    await at("/albums/1");
    await jump("night dr");
    expect((await screen.findByRole("option", { selected: true })).textContent).toContain("Night driving");
    await keys("{Enter}");
    expect(await heading("Night driving")).toBeTruthy();
    await jump("tones");
    await screen.findAllByRole("option");
    await keys("{ArrowDown}");
    expect(screen.getAllByRole("option")[1]!.getAttribute("aria-selected")).toBe("true");
  });
  it("opens a song's album with the song chosen", async () => {
    await at("/playlists/1");
    await jump("short two");
    await screen.findByRole("option", { name: /^Short Two/ });
    await keys("{Enter}");
    await heading("Short Tones");
    expect(chosen(await screen.findByRole("grid"))).toEqual(["Short Two"]);
  });
  it("closes with Escape and gives the focus back", async () => {
    const table = await at("/albums/1");
    await jump("vid");
    await keys("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Go to" })).toBeNull();
    expect(document.activeElement).toBe(table);
  });
});
