import { StrictMode } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeServer } from "../../scenes/fake";
import { App } from "../../src/app";
import { ServerProvider } from "../../src/lib/context";
import type { Server } from "../../src/lib/server";
import type { Album, Artist, Playlist } from "../../src/library";

const keys = (typed: string) => userEvent.keyboard(typed);
const heading = (name: string | RegExp) => screen.findByRole("heading", { name, level: 1 });
const table = () => screen.findByRole("grid");
const titles = (grid: HTMLElement) => [...grid.querySelectorAll("[data-title]")].map((cell) => cell.textContent);
const dialog = (name?: string | RegExp) => screen.findByRole("dialog", name === undefined ? {} : { name });
const pick = async (name: string | RegExp) => userEvent.click(await screen.findByRole("menuitem", { name }));
const more = async () => userEvent.click(await screen.findByRole("button", { name: "More" }));
const press = async (name: string) => userEvent.click(within(await dialog()).getByRole("button", { name }));
const field = (name: string) => screen.findByLabelText<HTMLInputElement>(name);
const fill = async (name: string, value: string) => {
  await userEvent.clear(await field(name));
  if (value) await userEvent.type(await field(name), value);
};
const rightClick = async (title: string) => fireEvent.contextMenu(within(await table()).getByText(title));
const player = () => screen.findByRole("contentinfo", { name: "Player" });

function open(path: string, different: Partial<Server> = {}) {
  window.location.hash = path;
  const server = fakeServer(different);
  const change = vi.spyOn(server, "change");
  const setCover = vi.spyOn(server, "setCover");
  render(
    <StrictMode>
      <ServerProvider value={server}>
        <App />
      </ServerProvider>
    </StrictMode>,
  );
  const writes = () =>
    change.mock.calls.filter(([, where]) => where.startsWith("/api")).map(([method, where]) => `${method} ${where}`);
  const album = (id: number) => server.read<Album>(`/web/albums/${id}`);
  const artist = (id: number) => server.read<Artist>(`/web/artists/${id}`);
  return { server, change, setCover, writes, album, artist };
}

// A server that can't be reached for some of its changes.
function failing(when: (path: string) => boolean): Partial<Server> {
  const { read, change } = fakeServer();
  return {
    read,
    change: (method, path, body) => (when(path) ? Promise.reject({ kind: "offline" }) : change(method, path, body)),
  };
}

beforeEach(() => {
  localStorage.clear();
  window.location.hash = "";
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(800);
  Element.prototype.scrollTo = () => undefined;
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockReturnValue(undefined);
  URL.createObjectURL = () => "blob:chosen";
  URL.revokeObjectURL = () => undefined;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("editing a song", () => {
  it("opens with a key, and sends only what changed", async () => {
    const { change } = open("/albums/2");
    const grid = await table();
    await keys("{ArrowDown}{Control>}i{/Control}");
    await dialog("Edit “Short Two”");
    expect(document.activeElement).toBe(await field("Title"));
    await fill("Title", "Short Too");
    await fill("Year", "1986");
    await keys("{Enter}");
    await vi.waitFor(() => expect(titles(grid)).toEqual(["Short One", "Short Too", "Short Three"]));
    expect(change).toHaveBeenCalledWith("PUT", "/api/v1/tracks/4", {
      track: { title: "Short Too", release_year: 1986 },
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(grid);
  });
  it("sends nothing when nothing changed", async () => {
    const { writes } = open("/albums/2");
    await rightClick("Short One");
    await pick(/^Edit…/);
    await field("Title");
    await press("Save");
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(writes()).toEqual([]);
  });
  it("says where the song went when its artist or album changed", async () => {
    open("/albums/2");
    await rightClick("Short One");
    await pick(/^Edit…/);
    await fill("Album", "Long Tones");
    await press("Save");
    expect((await screen.findByRole("status")).textContent).toBe("“Short One” is on “Long Tones” by Neon Harbour now.");
  });
  it("adds and takes off genres one by one", async () => {
    const { server, writes } = open("/albums/2");
    await server.change("POST", "/api/v1/taggings", { taggable_id: 3, name: "ambient" });
    await rightClick("Short One");
    await pick(/^Edit…/);
    expect((await field("Genres")).value).toBe("ambient");
    await fill("Genres", "Synthwave");
    await press("Save");
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(writes().slice(1)).toEqual(["DELETE /api/v1/taggings/9000", "POST /api/v1/taggings"]);
    const { tags } = await server.read<{ tags: { name: string }[] }>("/api/v1/tracks/3");
    expect(tags.map(({ name }) => name)).toEqual(["synthwave"]);
  });
  it("says that the rest is saved when a genre is not, and doesn't send it again", async () => {
    let refuse = true;
    const { change } = open(
      "/albums/2",
      failing((path) => refuse && path.includes("taggings")),
    );
    await rightClick("Short One");
    await pick(/^Edit…/);
    await fill("Title", "Shorter");
    await fill("Genres", "synthwave");
    await press("Save");
    expect((await screen.findByRole("alert")).textContent).toContain("Everything but the genres is saved");
    refuse = false;
    await press("Save");
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(change.mock.calls.filter(([method]) => method === "PUT")).toHaveLength(1);
  });
  it("isn't offered for several songs at once", async () => {
    open("/albums/2");
    await table();
    await keys("{Control>}a{/Control}{Control>}i{/Control}");
    expect(screen.queryByRole("dialog")).toBeNull();
    await rightClick("Short One");
    expect(screen.queryByRole("menuitem", { name: /^Edit…/ })).toBeNull();
  });
  it("keeps what was typed when somebody clicks beside the dialog", async () => {
    open("/albums/2");
    await rightClick("Short One");
    await pick(/^Edit…/);
    await fill("Title", "Typed");
    fireEvent.mouseDown((await dialog()).parentElement!);
    expect((await field("Title")).value).toBe("Typed");
  });
  it("gives the song its new name in the player too", async () => {
    open("/albums/2");
    await table();
    await keys("{Enter}");
    await within(await player()).findByText("Short One");
    await keys("{Control>}i{/Control}");
    await fill("Title", "Renamed");
    await press("Save");
    await within(await player()).findByText("Renamed");
  });
});

describe("deleting songs", () => {
  it("asks first, and Return alone keeps them", async () => {
    const { server, writes } = open("/albums/2");
    const grid = await table();
    await keys("{Shift>}{ArrowDown}{/Shift}");
    await rightClick("Short Two");
    await pick("Delete from library…");
    expect((await dialog("Delete 2 songs from your library?")).textContent).toContain("can't be undone");
    await keys("{Enter}");
    expect(writes()).toEqual([]);
    await rightClick("Short Two");
    await pick("Delete from library…");
    await press("Delete");
    await vi.waitFor(() => expect(titles(grid)).toEqual(["Short Three"]));
    expect(writes()).toEqual(["DELETE /api/v1/tracks/3", "DELETE /api/v1/tracks/4"]);
    expect((await server.read<Playlist>("/web/playlists/1")).tracks).toHaveLength(118);
  });
  it("never happens from the Delete key", async () => {
    open("/albums/2");
    await table();
    await keys("{Delete}{Backspace}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("is worded apart from leaving a playlist", async () => {
    open("/playlists/1");
    await rightClick("First Tone");
    const offered = screen.getAllByRole("menuitem").map((one) => one.textContent);
    expect(offered.filter((one) => /Remove|Delete/.test(one!))).toEqual([
      expect.stringContaining("Remove from playlist…"),
      "Delete from library…",
    ]);
  });
  it("says how far it came when one fails, and goes on from there", async () => {
    let refuse = true;
    const { writes } = open(
      "/albums/2",
      failing((path) => refuse && path.endsWith("/4")),
    );
    await table();
    await keys("{Control>}a{/Control}");
    await rightClick("Short One");
    await pick("Delete from library…");
    await press("Delete");
    expect((await screen.findByRole("alert")).textContent).toContain("1 of 3 songs");
    refuse = false;
    await press("Delete");
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(writes().filter((one) => one.endsWith("/3"))).toHaveLength(1);
    expect(writes().at(-1)).toBe("DELETE /api/v1/tracks/5");
  });
  it("moves the player on from a song that is gone, and empties it with the last", async () => {
    open("/albums/2");
    await table();
    await keys("{Enter}");
    await within(await player()).findByText("Short One");
    await rightClick("Short One");
    await pick("Delete from library…");
    await press("Delete");
    await within(await player()).findByText("Short Two");
    await keys("{Control>}a{/Control}");
    await rightClick("Short Two");
    await pick("Delete from library…");
    await press("Delete");
    await vi.waitFor(() => expect(screen.queryByRole("contentinfo", { name: "Player" })).toBeNull());
    expect(localStorage.getItem("synthwaves.queue")).toBeNull();
  });
});

it("Now Playing goes with the last song in the queue", async () => {
  open("/albums/2");
  await table();
  await keys("{Control>}a{/Control}{Enter}");
  await player();
  await userEvent.click(within(await player()).getByRole("button", { name: "Now Playing" }));
  await rightClick("Short One");
  await pick("Delete from library…");
  await press("Delete");
  await vi.waitFor(() => expect(screen.queryByRole("contentinfo", { name: "Player" })).toBeNull());
  expect(screen.queryByRole("region", { name: "Now Playing" })).toBeNull();
  // And it stays away when something plays again.
  window.location.hash = "/albums/1";
  await heading("Test Tones");
  await userEvent.dblClick(within(await table()).getByText("First Tone"));
  await player();
  expect(screen.queryByRole("region", { name: "Now Playing" })).toBeNull();
});

describe("an album", () => {
  it("is edited from its page, and warns that its songs change artist with it", async () => {
    const { change, album } = open("/albums/2");
    await heading("Short Tones");
    await more();
    await pick("Edit…");
    await fill("Title", "Shorter Tones");
    expect((await dialog()).textContent).not.toContain("Every song on it");
    await fill("Artist", "Vector Coast");
    expect((await dialog()).textContent).toContain("Every song on it");
    await press("Save");
    await heading("Shorter Tones");
    expect(change).toHaveBeenCalledWith("PUT", "/api/v1/albums/2", {
      album: { title: "Shorter Tones", artist_name: "Vector Coast" },
    });
    expect((await album(2)).songs[0]!.artist).toBe("Vector Coast");
  });
  it("gets a new cover, and loses it", async () => {
    const { setCover, writes } = open("/albums/2");
    await heading("Short Tones");
    await more();
    await pick("Edit…");
    const picture = new File(["x"], "sun.png", { type: "image/png" });
    await userEvent.upload(await screen.findByLabelText("Cover picture"), picture);
    expect((await dialog()).textContent).toContain("sun.png");
    expect(setCover).not.toHaveBeenCalled();
    await press("Save");
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(setCover).toHaveBeenCalledWith(2, picture);
    await more();
    await pick("Edit…");
    await field("Title");
    await press("Remove cover");
    await press("Save");
    await vi.waitFor(() => expect(writes()).toEqual(["DELETE /api/v1/albums/2/cover"]));
  });
  it("turns down a picture that is too big before sending it", async () => {
    const { setCover } = open("/albums/2");
    await heading("Short Tones");
    await more();
    await pick("Edit…");
    const picture = new File(["x"], "huge.png", { type: "image/png" });
    Object.defineProperty(picture, "size", { value: 11 * 1024 * 1024 });
    await userEvent.upload(await screen.findByLabelText("Cover picture"), picture);
    expect((await screen.findByRole("alert")).textContent).toContain("10 MB");
    expect((await dialog()).textContent).not.toContain("huge.png");
    expect(setCover).not.toHaveBeenCalled();
  });
  it("is deleted with its songs, which the question counts", async () => {
    const { writes } = open("/albums/2");
    await heading("Short Tones");
    await more();
    await pick("Delete…");
    expect((await dialog("Delete “Short Tones”?")).textContent).toContain("3 songs");
    await keys("{Enter}");
    expect(writes()).toEqual([]);
    await more();
    await pick("Delete…");
    await screen.findByText(/3 songs/, { selector: "[role=dialog] p" });
    await press("Delete");
    await heading("Albums");
    expect(writes()).toEqual(["DELETE /api/v1/albums/2"]);
    await vi.waitFor(() => expect(screen.queryByRole("link", { name: /^Short Tones, / })).toBeNull());
  });
  it("takes in another one, and the queue follows its songs", async () => {
    const { change } = open("/albums/2");
    await table();
    await keys("{Enter}");
    await within(await player()).findByText("Short One");
    window.location.hash = "/albums/1";
    await heading("Test Tones");
    await more();
    await pick("Merge another album into this…");
    await dialog();
    await keys("short tones{Enter}");
    await dialog("Merge “Short Tones” into “Test Tones”?");
    await press("Merge");
    await vi.waitFor(() =>
      expect(change).toHaveBeenCalledWith("POST", "/api/v1/albums/1/merge", { source_album_id: 2 }),
    );
    await vi.waitFor(async () => expect(titles(await table())).toHaveLength(5));
    await vi.waitFor(async () =>
      expect(
        within(await player())
          .getByRole("link", { name: "Short One" })
          .getAttribute("href"),
      ).toBe("#/albums/1"),
    );
  });
  it("offers the same from its cover, with a right click", async () => {
    open("/albums");
    fireEvent.contextMenu(await screen.findByRole("link", { name: /^Short Tones, / }));
    expect(screen.getAllByRole("menuitem").map((one) => one.textContent)).toEqual([
      "Download",
      "Edit…",
      "Merge another album into this…",
      "Delete…",
    ]);
  });
});

describe("an artist", () => {
  it("is renamed, and says so when the name is taken", async () => {
    const { change } = open("/artists/2");
    await heading("Neon Harbour");
    await more();
    await pick("Edit…");
    await fill("Name", "Vector Coast");
    await press("Save");
    expect((await screen.findByRole("alert")).textContent).toBe("Name has already been taken.");
    await fill("Name", "Neon Harbor");
    await press("Save");
    await heading("Neon Harbor");
    expect(change).toHaveBeenLastCalledWith("PUT", "/api/v1/artists/2", { artist: { name: "Neon Harbor" } });
  });
  it("is deleted with everything, and the question counts it", async () => {
    const { server, artist } = open("/artists/2");
    await heading("Neon Harbour");
    await server.change("PUT", "/api/v1/tracks/3", { track: { album_title: "Guests" } });
    const { songs } = await artist(2);
    await more();
    await pick("Delete…");
    const said = (await screen.findByText(/album/, { selector: "[role=dialog] p" })).textContent;
    expect(said).toContain("21 albums");
    expect(said).toContain(`${songs.length} songs`);
    await press("Delete");
    await heading("Artists");
    await vi.waitFor(() => expect(screen.queryByRole("link", { name: /^Neon Harbour, / })).toBeNull());
  });
  it("takes in another one", async () => {
    const { change, artist } = open("/artists/1");
    await heading("The Midnight Drive");
    await more();
    await pick("Merge another artist into this…");
    await dialog();
    await keys("neon{Enter}");
    await dialog("Merge “Neon Harbour” into “The Midnight Drive”?");
    await press("Merge");
    await vi.waitFor(() =>
      expect(change).toHaveBeenCalledWith("POST", "/api/v1/artists/1/merge", { source_artist_id: 2 }),
    );
    expect((await artist(1)).songs.some(({ title }) => title === "Short One")).toBe(true);
  });
});

it("an edit form says why when what it is about can't be read", async () => {
  const works = fakeServer().read;
  open("/albums/2", {
    read: (path) => (path.startsWith("/api/v1/tracks") ? Promise.reject({ kind: "not_found" }) : works(path)),
  });
  await rightClick("Short One");
  await pick(/^Edit…/);
  expect((await screen.findByRole("alert")).textContent).toContain("isn't in your library any more");
  await press("Cancel");
  expect(screen.queryByRole("dialog")).toBeNull();
});
