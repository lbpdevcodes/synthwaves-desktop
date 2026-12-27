import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeServer } from "../../scenes/fake";
import { App } from "../../src/app";
import { ServerProvider } from "../../src/lib/context";
import type { Download, DownloadNews, Keeping, Server } from "../../src/lib/server";
import type { Album, ListedPlaylist, Playlist } from "../../src/library";
import type { ListedTrack } from "../../src/player/queue";

const song = (id: number, different: Partial<ListedTrack> = {}): ListedTrack => ({
  id,
  title: `Song ${id}`,
  artist: "Test Pilot",
  artist_id: 1,
  album: "Test Tones",
  album_id: 1,
  cover_id: null,
  duration: 60,
  gain_db: null,
  has_audio: true,
  ...different,
});
const as = (keeping: Keeping, ...songs: ListedTrack[]): Download[] => songs.map((song) => ({ song, keeping }));
const kept = (...songs: ListedTrack[]) => as({ kind: "kept", size: 5_000_000 }, ...songs);
const waiting = (...songs: ListedTrack[]) => as({ kind: "waiting" }, ...songs);
const failed = (...songs: ListedTrack[]) => as({ kind: "failed", error: { kind: "not_found" } }, ...songs);

// The window, with downloads worked by the test.
function open(path: string, before: Download[] | Promise<Download[]> = [], different: Partial<Server> = {}) {
  window.location.hash = path;
  const ears = new Set<(news: DownloadNews) => void>();
  const downloads = {
    all: vi.fn(async () => before),
    add: vi.fn<(songs: ListedTrack[]) => Promise<void>>().mockResolvedValue(),
    again: vi.fn(async () => undefined),
    stop: vi.fn(async () => undefined),
    remove: vi.fn<(ids: number[]) => Promise<void>>().mockResolvedValue(),
    revise: vi.fn<(songs: ListedTrack[]) => Promise<void>>().mockResolvedValue(),
    hear: (ear: (news: DownloadNews) => void) => {
      ears.add(ear);
      return () => void ears.delete(ear);
    },
  };
  const server = fakeServer({ downloads, ...different });
  render(
    <StrictMode>
      <ServerProvider value={server}>
        <App />
      </ServerProvider>
    </StrictMode>,
  );
  const hears = (news: Partial<DownloadNews>) =>
    act(() => ears.forEach((ear) => ear({ going: false, downloads: [], gone: [], ...news })));
  const album = (id: number) => server.read<Album>(`/web/albums/${id}`);
  return { server, downloads, hears, album };
}

beforeEach(() => {
  localStorage.clear();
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

const heading = (name: string) => screen.findByRole("heading", { name, level: 1 });
const table = () => screen.findByRole("grid");
const titles = (grid: HTMLElement) => [...grid.querySelectorAll("[data-title]")].map((cell) => cell.textContent);
const button = (name: string | RegExp) => screen.findByRole<HTMLButtonElement>("button", { name });
const pick = async (name: string) => userEvent.click(await screen.findByRole("menuitem", { name }));
const rightClick = async (title: string) => fireEvent.contextMenu(within(await table()).getByText(title));
const ids = (call: ListedTrack[] | undefined) => call?.map(({ id }) => id);

describe("downloading", () => {
  it("an album is downloaded from its page, which says how that goes", async () => {
    const { downloads, hears, album } = open("/albums/2");
    const { songs } = await album(2);
    await userEvent.click(await button("Download"));
    expect(ids(downloads.add.mock.calls[0]![0])).toEqual(songs.filter((one) => one.has_audio).map(({ id }) => id));

    const heard = songs.filter((one) => one.has_audio);
    hears({ going: true, downloads: waiting(...heard) });
    expect((await button("Downloading…")).disabled).toBe(true);
    hears({ downloads: kept(...heard) });
    expect((await button("Downloaded")).disabled).toBe(true);
  });

  it("chosen songs are downloaded from their menu, and removed there too", async () => {
    const { downloads, hears, album } = open("/albums/2");
    const [first] = (await album(2)).songs;
    await rightClick(first!.title);
    await pick("Download");
    expect(ids(downloads.add.mock.calls[0]![0])).toEqual([first!.id]);

    hears({ downloads: kept(first!) });
    await rightClick(first!.title);
    expect(screen.queryByRole("menuitem", { name: "Download" })).toBeNull();
    await pick("Remove download");
    expect(downloads.remove).toHaveBeenCalledWith([first!.id]);
  });

  it("a playlist and an album are downloaded from their covers", async () => {
    const { downloads, server, album } = open("/playlists");
    const { playlists } = await server.read<{ playlists: ListedPlaylist[] }>("/web/playlists");
    const { id, name } = playlists.find((one) => one.id !== "favorites")!;
    fireEvent.contextMenu(await screen.findByRole("link", { name: new RegExp(name) }));
    await pick("Download");
    const { tracks } = await server.read<Playlist>(`/web/playlists/${id}`);
    await waitFor(() => expect(new Set(ids(downloads.add.mock.lastCall?.[0]))).toEqual(new Set(ids(tracks))));

    await userEvent.click(screen.getByRole("link", { name: "Albums" }));
    const [cover] = await screen.findAllByRole("link", { name: /Test Tones/ });
    fireEvent.contextMenu(cover!);
    await pick("Download");
    const { songs } = await album(1);
    await waitFor(() => expect(ids(downloads.add.mock.lastCall?.[0])).toEqual(ids(songs)));
  });

  it("a song that is here has a mark, and one on its way another", async () => {
    const { hears, album } = open("/albums/2");
    const [first, second] = (await album(2)).songs;
    const row = async (title: string) =>
      within(await table())
        .getByText(title)
        .closest<HTMLElement>("[role=row]")!;
    await row(first!.title);
    hears({ going: true, downloads: [...kept(first!), ...waiting(second!)] });
    expect(within(await row(first!.title)).getByRole("img", { name: "Downloaded" })).toBeTruthy();
    expect(within(await row(second!.title)).getByRole("img", { name: "Downloading" })).toBeTruthy();
    hears({ gone: [first!.id] });
    expect(within(await row(first!.title)).queryByRole("img", { name: "Downloaded" })).toBeNull();
  });

  it("says why when it can't be asked for", async () => {
    const { downloads } = open("/albums/2");
    downloads.add.mockRejectedValueOnce({ kind: "no_room" });
    await userEvent.click(await button("Download"));
    expect((await screen.findByRole("alert")).textContent).toContain("disk");
  });
});

describe("the Downloads page", () => {
  it("is in the sidebar and on a key, and lists what is here with the room it takes", async () => {
    open("/albums", [...kept(song(1), song(2)), ...waiting(song(3))]);
    await heading("Albums");
    await userEvent.keyboard("{Control>}6{/Control}");
    await heading("Downloads");
    expect(titles(await table())).toEqual(["Song 1", "Song 2"]);
    expect(await screen.findByText("2 songs, 2 min. 10 MB on this computer.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Downloads" })).toBeTruthy();
  });

  it("says how to download something when there is nothing", async () => {
    open("/downloads");
    await heading("Downloads");
    expect(await screen.findByText(/play without a connection/)).toBeTruthy();
  });

  it("removes them all, once asked", async () => {
    const { downloads } = open("/downloads", kept(song(1), song(2)));
    await userEvent.click(await button("Remove all…"));
    expect(downloads.remove).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    expect(downloads.remove).toHaveBeenCalledWith([1, 2]);
  });

  it("shows the song on its way, and stops", async () => {
    const { downloads, hears } = open("/downloads", waiting(song(1), song(2)));
    await heading("Downloads");
    hears({ going: true, downloads: as({ kind: "coming", percent: 40 }, song(1)) });
    const bar = await screen.findByRole("progressbar", { name: "Song 1" });
    expect(bar.getAttribute("aria-valuenow")).toBe("40");
    expect(screen.getByText("Downloading, with 2 songs to go")).toBeTruthy();
    await userEvent.click(await button("Stop"));
    expect(downloads.stop).toHaveBeenCalled();
  });

  it("goes on with stopped ones, or gives them up", async () => {
    const { downloads } = open("/downloads", [...kept(song(1)), ...waiting(song(2))]);
    expect(await screen.findByText("Stopped, with 1 song to go")).toBeTruthy();
    await userEvent.click(await button("Go on"));
    expect(downloads.again).toHaveBeenCalled();
    await userEvent.click(await button("Cancel"));
    expect(downloads.remove).toHaveBeenCalledWith([2]);
  });

  it("names those that failed and why, and tries them again", async () => {
    const { downloads } = open("/downloads", [...kept(song(1)), ...failed(song(2))]);
    expect(await screen.findByText("1 song couldn't be downloaded")).toBeTruthy();
    expect(screen.getByText("Song 2")).toBeTruthy();
    expect(screen.getByText(/isn't in your library any more/)).toBeTruthy();
    await userEvent.click(await button("Try again"));
    expect(downloads.again).toHaveBeenCalled();
  });

  it("is told of from any page when some fail", async () => {
    const { hears } = open("/albums");
    await heading("Albums");
    hears({ going: true, downloads: waiting(song(1)) });
    hears({ going: true, downloads: failed(song(1)) });
    expect(screen.queryByRole("alert")).toBeNull();
    hears({ going: false });
    expect((await screen.findByRole("alert")).textContent).toBe("1 song couldn't be downloaded. See Downloads.");
  });
});

it("what is heard before the list has come is newer than the list", async () => {
  let answer: (list: Download[]) => void = () => undefined;
  const list = new Promise<Download[]>((resolve) => (answer = resolve));
  const { hears } = open("/downloads", list);
  await heading("Downloads");
  hears({ downloads: kept(song(1)) });
  await act(async () => answer([...waiting(song(1)), ...kept(song(2))]));
  expect(titles(await table())).toEqual(["Song 1", "Song 2"]);
});

describe("with no connection", () => {
  const offline = { read: () => Promise.reject({ kind: "offline" }) };

  it("the app opens at what is on this computer", async () => {
    open("", kept(song(1)), offline);
    await heading("Downloads");
    expect(titles(await table())).toEqual(["Song 1"]);
    // Home itself can still be gone to.
    await userEvent.click(screen.getByRole("link", { name: "Home" }));
    await heading("Home");
    await screen.findByText(/Couldn't load what you played/);
    expect(screen.queryByRole("heading", { name: "Downloads" })).toBeNull();
  });

  it("with nothing downloaded it says what is wrong", async () => {
    open("", [], offline);
    await screen.findByText(/Couldn't load what you played/);
    expect(await heading("Home")).toBeTruthy();
  });

  it("a page that can't be read leads to them", async () => {
    open("/albums", kept(song(1)), offline);
    await userEvent.click(await button("Go to Downloads"));
    await heading("Downloads");
  });
});

describe("an edit", () => {
  const press = async (name: string) => {
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(await within(dialog).findByRole("button", { name }));
  };

  it("renames what is on this computer", async () => {
    const { downloads, hears, album } = open("/albums/2");
    const [first, second] = (await album(2)).songs;
    await table();
    hears({ downloads: kept(first!) });
    await rightClick(first!.title);
    await pick("Edit…");
    const field = await screen.findByLabelText("Title");
    await userEvent.clear(field);
    await userEvent.type(field, "Another name");
    await press("Save");
    await waitFor(() => expect(downloads.revise).toHaveBeenCalled());
    const [songs] = downloads.revise.mock.lastCall!;
    expect(songs).toEqual([expect.objectContaining({ id: first!.id, title: "Another name", has_audio: true })]);
    expect(second).toBeTruthy();
  });

  it("that deletes a song or an album removes it from this computer", async () => {
    const { downloads, hears, album } = open("/albums/2");
    const [first, second] = (await album(2)).songs;
    await table();
    hears({ downloads: kept(first!, second!, song(999)) });
    await rightClick(first!.title);
    await pick("Delete from library…");
    await press("Delete");
    await waitFor(() => expect(downloads.remove).toHaveBeenLastCalledWith([first!.id]));
    hears({ gone: [first!.id] });
    await userEvent.click(await button("More"));
    await pick("Delete…");
    await press("Delete");
    await waitFor(() => expect(downloads.remove).toHaveBeenLastCalledWith([second!.id]));
  });
});
