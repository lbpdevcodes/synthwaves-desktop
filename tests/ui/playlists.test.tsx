import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeServer } from "../../scenes/fake";
import { App } from "../../src/app";
import { ServerProvider } from "../../src/lib/context";
import type { Server } from "../../src/lib/server";

const keys = (typed: string) => userEvent.keyboard(typed);
const heading = (name: string | RegExp) => screen.findByRole("heading", { name, level: 1 });
const table = () => screen.findByRole("grid");
const titles = (grid: HTMLElement) => [...grid.querySelectorAll("[data-title]")].map((cell) => cell.textContent);
const chosen = (grid: HTMLElement) =>
  [...grid.querySelectorAll("[aria-selected=true] [data-title]")].map((cell) => cell.textContent);
const dialog = () => screen.findByRole("dialog");
const pick = async (name: string | RegExp) => userEvent.click(await screen.findByRole("menuitem", { name }));

const originals = new WeakMap<Server, Server["change"]>();

function open(path: string, different: Partial<Server> = {}) {
  window.location.hash = path;
  const server = fakeServer();
  Object.assign(server, different);
  originals.set(server, server.change);
  const change = vi.spyOn(server, "change");
  render(
    <StrictMode>
      <ServerProvider value={server}>
        <App />
      </ServerProvider>
    </StrictMode>,
  );
  const writes = () => change.mock.calls.map(([method, where]) => `${method} ${where}`);
  return { server, change, writes };
}
// Long enough for a change nobody wants to show itself.
const settled = () => act(() => new Promise((ok) => setTimeout(ok, 30)));
const songsNow = async (server: Server, id: number) =>
  (await server.read<{ tracks: { title: string }[] }>(`/web/playlists/${id}`)).tracks.map(({ title }) => title);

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

describe("a new playlist", () => {
  it("is asked for with a key, named, and opened", async () => {
    const { change } = open("/albums");
    await heading("Albums");
    await keys("{Control>}n{/Control}");
    expect(within(await dialog()).getByRole("textbox", { name: "Name" })).toBe(document.activeElement);
    await keys("  Dusk {Enter}");
    await heading("Dusk");
    expect(change).toHaveBeenCalledWith("POST", "/api/v1/playlists", { playlist: { name: "Dusk" }, track_ids: [] });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("needs a name", async () => {
    const { change } = open("/playlists");
    await userEvent.click(await screen.findByRole("button", { name: "New playlist" }));
    await dialog();
    await keys("   {Enter}");
    expect(change).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });
  it("says why it was turned down, and keeps what was typed", async () => {
    open("/playlists", { change: () => Promise.reject({ kind: "invalid", why: "Name is too long" }) });
    await heading("Playlists");
    await keys("{Control>}n{/Control}");
    await dialog();
    await keys("Dusk{Enter}");
    expect((await screen.findByRole("alert")).textContent).toBe("Name is too long.");
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Name" }).value).toBe("Dusk");
  });
});

describe("adding songs to a playlist", () => {
  it("finds the playlist by its first letters, and says how many went in", async () => {
    const { change } = open("/albums/2");
    await table();
    await keys("{Control>}a{/Control}{Control>}{Shift>}a{/Shift}{/Control}");
    await dialog();
    await keys("sun{Enter}");
    expect((await screen.findByRole("status")).textContent).toBe("“Sunday” had these songs already.");
    expect(change).toHaveBeenCalledWith("POST", "/api/v1/playlists/4/tracks", { track_ids: [3, 4, 5] });
    expect(document.activeElement).toBe(await table());
  });
  it("makes a playlist of them when none has the name", async () => {
    const { change } = open("/albums/2");
    const grid = await table();
    fireEvent.contextMenu(within(grid).getByText("Short Two"));
    await pick(/^Add to playlist…/);
    await dialog();
    await keys("Brand new{Enter}");
    expect((await screen.findByRole("status")).textContent).toBe("Made “Brand new” with 1 song.");
    expect(change).toHaveBeenCalledWith("POST", "/api/v1/playlists", {
      playlist: { name: "Brand new" },
      track_ids: [4],
    });
  });
  it("never offers Favorites, which isn't a playlist of its own", async () => {
    open("/albums/2");
    await table();
    await keys("{Control>}{Shift>}a{/Shift}{/Control}");
    await dialog();
    await keys("fav");
    expect(screen.getAllByRole("option").map((one) => one.textContent)).toEqual(["Make a new playlist, “fav”"]);
  });
});

describe("taking songs out of a playlist", () => {
  it("asks, then takes out the chosen ones by their place in it", async () => {
    const { server, writes } = open("/playlists/1");
    const grid = await table();
    const before = titles(grid);
    await keys("{ArrowDown}{Shift>}{ArrowDown}{/Shift}{Delete}");
    expect((await dialog()).textContent).toContain("Remove 2 songs from “Night driving”?");
    await keys("{Enter}");
    await vi.waitFor(() =>
      expect(writes()).toEqual(["DELETE /api/v1/playlists/1/tracks/1002", "DELETE /api/v1/playlists/1/tracks/1003"]),
    );
    await vi.waitFor(() => expect(titles(grid).slice(0, 2)).toEqual([before[0], before[3]]));
    expect((await songsNow(server, 1)).length).toBe(118);
    expect(document.activeElement).toBe(grid);
  });
  it("takes out the right ones from a sorted list", async () => {
    const { server } = open("/playlists/1");
    const grid = await table();
    const last = (await songsNow(server, 1)).toSorted((a, b) => b.localeCompare(a))[0]!;
    await userEvent.click(within(grid).getByRole("button", { name: "Title" }));
    await userEvent.click(within(grid).getByRole("button", { name: /^Title/ }));
    await userEvent.click(within(grid).getByText(last));
    await keys("{Backspace}");
    await dialog();
    await keys("{Enter}");
    await vi.waitFor(async () => expect(await songsNow(server, 1)).not.toContain(last));
    expect((await songsNow(server, 1)).length).toBe(119);
  });
  it("changes nothing when the playlist is no longer what is shown", async () => {
    const { server, writes } = open("/playlists/1");
    const grid = await table();
    await server.change("PUT", "/api/v1/playlists/1/track_order", {
      playlist_track_ids: Array.from({ length: 120 }, (_, index) => 1120 - index),
    });
    const now = await songsNow(server, 1);
    await keys("{Delete}");
    await dialog();
    await keys("{Enter}");
    expect((await screen.findByRole("alert")).textContent).toContain("changed somewhere else");
    expect(writes().filter((one) => one.startsWith("DELETE"))).toEqual([]);
    await vi.waitFor(() => expect(titles(grid)[0]).toBe(now[0]));
  });
  it("isn't offered on an album or in Favorites", async () => {
    open("/albums/2");
    await table();
    await keys("{Delete}");
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => void (window.location.hash = "/playlists/favorites"));
    await heading("Favorites");
    await keys("{Delete}{Alt>}{ArrowDown}{/Alt}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("a playlist's order", () => {
  it("changes with Option or Alt and the arrows, and the song stays chosen", async () => {
    const { server } = open("/playlists/1");
    const grid = await table();
    const [a, b, c] = titles(grid);
    await keys("{Alt>}{ArrowDown}{ArrowDown}{/Alt}");
    expect(titles(grid).slice(0, 3)).toEqual([b, c, a]);
    expect(chosen(grid)).toEqual([a]);
    await vi.waitFor(async () => expect((await songsNow(server, 1)).slice(0, 3)).toEqual([b, c, a]));
    expect((await songsNow(server, 1)).length).toBe(120);
  });
  it("is sent once for all the steps made while the last one was on its way", async () => {
    const { server, change, writes } = open("/playlists/1");
    const grid = await table();
    const [a, b, c, , e, f] = titles(grid);
    let finish: () => void = () => undefined;
    const held = new Promise<void>((ok) => (finish = ok));
    const through = originals.get(server)!;
    change.mockImplementation(async (...asked) => {
      await held;
      return through(...asked);
    });
    await keys("{Alt>}{ArrowDown}{ArrowDown}{ArrowDown}{/Alt}");
    await keys("{ArrowUp}{Delete}");
    await dialog();
    await keys("{Enter}{Alt>}{ArrowDown}{/Alt}");
    expect(titles(grid).slice(0, 4)).toEqual([b, c, e, a]);
    finish();
    await vi.waitFor(async () => expect((await songsNow(server, 1)).slice(0, 5)).toEqual([b, c, e, a, f]));
    expect(writes().map((one) => one.replace(/\/\d+$/, ""))).toEqual([
      "PUT /api/v1/playlists/1/track_order",
      "DELETE /api/v1/playlists/1/tracks",
      "PUT /api/v1/playlists/1/track_order",
    ]);
  });
  it("stays as it was when the button comes up outside the window, unheard", async () => {
    const { change } = open("/playlists/1");
    const grid = await table();
    const before = titles(grid);
    fireEvent.mouseDown(within(grid).getByText(before[0]!), { button: 0, clientY: 10 });
    fireEvent.mouseMove(window, { clientY: 200, buttons: 1 });
    fireEvent.mouseMove(window, { clientY: 100, buttons: 0 });
    fireEvent.mouseUp(window, { clientY: 100 });
    fireEvent.mouseDown(within(grid).getByText(before[0]!), { button: 0, clientY: 10 });
    fireEvent.mouseMove(window, { clientY: 200, buttons: 1 });
    fireEvent.blur(window);
    fireEvent.mouseUp(window, { clientY: 200 });
    await settled();
    expect(titles(grid)).toEqual(before);
    expect(change).not.toHaveBeenCalled();
  });
  it("changes by dragging, several songs at once", async () => {
    const { server } = open("/playlists/1");
    const grid = await table();
    const [a, b, c, d] = titles(grid) as [string, string, string, string];
    await userEvent.click(within(grid).getByText(a));
    await keys("{Shift>}{ArrowDown}{/Shift}");
    fireEvent.mouseDown(within(grid).getByText(b), { button: 0, clientY: 50 });
    fireEvent.mouseMove(window, { clientY: 60, buttons: 1 });
    fireEvent.mouseMove(window, { clientY: 4 * 36 + 2, buttons: 1 });
    fireEvent.mouseUp(window, { clientY: 4 * 36 + 2 });
    await vi.waitFor(() => expect(titles(grid).slice(0, 4)).toEqual([c, d, a, b]));
    expect(chosen(grid)).toEqual([a, b]);
    await vi.waitFor(async () => expect((await songsNow(server, 1)).slice(0, 4)).toEqual([c, d, a, b]));
  });
  it("stays as it was when a drag is given up with Escape", async () => {
    const { change } = open("/playlists/1");
    const grid = await table();
    const before = titles(grid);
    fireEvent.mouseDown(within(grid).getByText(before[0]!), { button: 0, clientY: 10 });
    fireEvent.mouseMove(window, { clientY: 200, buttons: 1 });
    await keys("{Escape}");
    fireEvent.mouseUp(window, { clientY: 200 });
    await settled();
    expect(titles(grid)).toEqual(before);
    expect(change).not.toHaveBeenCalled();
  });
  it("can't be changed while the list is sorted some other way", async () => {
    const { change } = open("/playlists/1");
    const grid = await table();
    await userEvent.click(within(grid).getByRole("button", { name: "Title" }));
    const before = titles(grid);
    await keys("{Alt>}{ArrowDown}{/Alt}");
    expect(titles(grid)).toEqual(before);
    expect(change).not.toHaveBeenCalled();
  });
  it("goes back, and says so, when the server doesn't take it", async () => {
    open("/playlists/1", { change: () => Promise.reject({ kind: "offline" }) });
    const grid = await table();
    const before = titles(grid);
    await keys("{Alt>}{ArrowDown}{/Alt}");
    expect((await screen.findByRole("alert")).textContent).toContain("Can't reach your server");
    await vi.waitFor(() => expect(titles(grid)).toEqual(before));
  });
});

describe("a playlist itself", () => {
  const more = async () => userEvent.click(await screen.findByRole("button", { name: "More" }));

  it("is renamed, starting from its name", async () => {
    const { change } = open("/playlists/1");
    await heading("Night driving");
    await more();
    await pick("Rename…");
    expect((await screen.findByRole<HTMLInputElement>("textbox", { name: "Name" })).value).toBe("Night driving");
    await userEvent.clear(screen.getByRole("textbox", { name: "Name" }));
    await keys("Dusk{Enter}");
    await heading("Dusk");
    expect(change).toHaveBeenCalledWith("PUT", "/api/v1/playlists/1", { playlist: { name: "Dusk" } });
  });
  it("is deleted after a question that Return alone doesn't answer, and its pin goes with it", async () => {
    localStorage.setItem("synthwaves.pins", JSON.stringify(["favorites", 1]));
    const { writes } = open("/playlists/1");
    await heading("Night driving");
    await more();
    await pick("Delete…");
    await dialog();
    await keys("{Enter}");
    expect(writes()).toEqual([]);
    await more();
    await pick("Delete…");
    await userEvent.click(within(await dialog()).getByRole("button", { name: "Delete" }));
    await heading("Playlists");
    expect(writes()).toEqual(["DELETE /api/v1/playlists/1"]);
    await vi.waitFor(() => expect(screen.queryByText("Night driving")).toBeNull());
    expect(JSON.parse(localStorage.getItem("synthwaves.pins")!)).toEqual(["favorites"]);
  });
  it("takes in another one, which then is gone", async () => {
    const { server, change } = open("/playlists/1");
    await heading("Night driving");
    await more();
    await pick("Merge another playlist into this…");
    await dialog();
    await keys("foc{Enter}");
    expect((await screen.findByRole("dialog", { name: /^Merge “Focus” into “Night driving”/ })).textContent).toContain(
      "can't be undone",
    );
    await userEvent.click(screen.getByRole("button", { name: "Merge" }));
    await vi.waitFor(() =>
      expect(change).toHaveBeenCalledWith("POST", "/api/v1/playlists/1/merge", { source_playlist_id: 2 }),
    );
    const { playlists } = await server.read<{ playlists: { name: string }[] }>("/web/playlists");
    expect(playlists.map(({ name }) => name)).not.toContain("Focus");
  });
  it("offers the same from its cover, with a right click", async () => {
    open("/playlists");
    fireEvent.contextMenu(await screen.findByRole("link", { name: /^Focus/ }));
    expect(screen.getAllByRole("menuitem").map((one) => one.textContent)).toEqual([
      "Pin to sidebar",
      "Download",
      "Rename…",
      "Merge another playlist into this…",
      "Delete…",
    ]);
  });
  it("offers Favorites only a pin and a download", async () => {
    open("/playlists");
    fireEvent.contextMenu(await screen.findByRole("link", { name: /^Favorites, / }));
    expect(screen.getAllByRole("menuitem").map((one) => one.textContent)).toEqual(["Unpin from sidebar", "Download"]);
  });
});

it("an edit after the sign-in has ended goes to the sign-in page, which says why", async () => {
  open("/playlists/1", { change: () => Promise.reject({ kind: "signed_out" }) });
  await table();
  await keys("{Alt>}{ArrowDown}{/Alt}");
  expect(await screen.findByLabelText(/password/i)).toBeTruthy();
  expect(screen.getByText("Your sign-in has ended. Sign in again.")).toBeTruthy();
});

describe("a dialog", () => {
  it("answers once, however often and however Return is pressed", async () => {
    const { writes } = open("/playlists/1");
    await table();
    await keys("{Control>}n{/Control}");
    await dialog();
    await keys("Dusk{Control>}{Enter}{Enter}{/Control}{Enter}");
    await heading("Dusk");
    expect(writes()).toEqual(["POST /api/v1/playlists"]);
  });
  it("answers once when two presses come before it is drawn again", async () => {
    const { writes } = open("/playlists/1");
    await table();
    await keys("{Control>}n{/Control}");
    await dialog();
    await keys("Dusk");
    act(() => {
      const form = screen.getByRole<HTMLFormElement>("dialog");
      form.requestSubmit();
      form.requestSubmit();
    });
    await heading("Dusk");
    expect(writes()).toEqual(["POST /api/v1/playlists"]);
  });
  it("keeps Tab going round inside it, both ways", async () => {
    open("/playlists/1");
    await table();
    await keys("{Control>}n{/Control}");
    await dialog();
    await keys("a");
    const names = [];
    for (const step of ["{Tab}", "{Tab}", "{Tab}", "{Shift>}{Tab}{/Shift}"]) {
      await keys(step);
      names.push(document.activeElement!.textContent);
    }
    expect(names).toEqual(["Cancel", "Create", "", "Create"]);
  });
  it("keeps the app's keys to itself, and Escape gives the focus back", async () => {
    open("/playlists/1");
    const grid = await table();
    await keys("{Control>}n{/Control}");
    await dialog();
    await keys("a{ArrowDown}{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(grid);
  });
  it("goes when somebody goes elsewhere", async () => {
    let choose: (item: string) => void = () => undefined;
    open("/playlists/1", { onMenu: (hear) => ((choose = hear), () => undefined) });
    await table();
    await keys("{Control>}n{/Control}");
    await dialog();
    act(() => choose("albums"));
    await heading("Albums");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
