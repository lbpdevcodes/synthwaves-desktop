import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeServer } from "../../scenes/fake";
import { App } from "../../src/app";
import { ServerProvider } from "../../src/lib/context";
import type { Server } from "../../src/lib/server";

const HOLD = 600;

// jsdom has no text tracks.
Object.defineProperty(HTMLTrackElement.prototype, "track", { value: { mode: "disabled" } });

// A window of this kind: touched or not, and as small as a phone's or not.
const on = ({ touch, compact }: { touch: boolean; compact: boolean }) =>
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("hover") ? touch : query.includes("width") && compact,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
const onAnIPad = () => on({ touch: true, compact: false });
const onAPhone = () => on({ touch: true, compact: true });

const open = (path: string, different: Partial<Server> = {}) => {
  window.location.hash = path;
  render(
    <StrictMode>
      <ServerProvider value={fakeServer(different)}>
        <App />
      </ServerProvider>
    </StrictMode>,
  );
};
const audio = () => document.querySelector("audio")!;
const rows = (grid: HTMLElement) =>
  within(grid)
    .getAllByRole("row")
    .filter((row) => row.hasAttribute("aria-rowindex"));
const titles = (grid: HTMLElement) => rows(grid).map((row) => row.querySelector("[data-title]")!.textContent);
const finger = { pointerType: "touch", isPrimary: true, button: 0, buttons: 1 };
const hold = async (element: Element) => {
  fireEvent.pointerDown(element, { ...finger, clientX: 20, clientY: 20 });
  await act(() => new Promise((done) => setTimeout(done, HOLD)));
  fireEvent.pointerUp(element, { ...finger, clientX: 20, clientY: 20 });
  fireEvent.click(element);
};

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(800);
  Element.prototype.scrollTo = () => undefined;
  let paused = true;
  vi.spyOn(HTMLMediaElement.prototype, "paused", "get").mockImplementation(() => paused);
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(async function (this: HTMLMediaElement) {
    paused = false;
    this.dispatchEvent(new Event("play"));
  });
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (this: HTMLMediaElement) {
    paused = true;
    this.dispatchEvent(new Event("pause"));
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("the system", () => {
  const seenAs = async (userAgent: string, maxTouchPoints: number) => {
    vi.stubGlobal("navigator", { userAgent, maxTouchPoints });
    vi.resetModules();
    const { isMac, hasCommandKey } = await import("../../src/lib/platform");
    return { isMac, hasCommandKey };
  };

  it.each([
    ["a Mac", "Macintosh; Intel Mac OS X 10_15_7", 0, { isMac: true, hasCommandKey: true }],
    ["an iPhone", "iPhone; CPU iPhone OS 18_7 like Mac OS X", 5, { isMac: false, hasCommandKey: true }],
    [
      "an iPad, which calls itself a Mac",
      "Macintosh; Intel Mac OS X 10_15_7",
      5,
      { isMac: false, hasCommandKey: true },
    ],
    ["Windows", "Windows NT 10.0; Win64; x64", 0, { isMac: false, hasCommandKey: false }],
  ])("knows %s", async (_, agent, points, known) => {
    expect(await seenAs(agent, points)).toEqual(known);
  });
});

describe("a song under a finger", () => {
  it("plays when it is tapped", async () => {
    onAnIPad();
    open("/albums/1");
    const row = rows(await screen.findByRole("grid"))[1]!;
    await userEvent.click(row.querySelector("[data-title]")!);
    await waitFor(() => expect(row.getAttribute("aria-current")).toBe("true"));
    expect(audio().paused).toBe(false);
  });

  it("only gets chosen by one click of a mouse", async () => {
    on({ touch: false, compact: false });
    open("/albums/1");
    const row = rows(await screen.findByRole("grid"))[1]!;
    await userEvent.click(row.querySelector("[data-title]")!);
    expect(row.getAttribute("aria-selected")).toBe("true");
    expect(audio().paused).toBe(true);
  });

  it("isn't marked as the keyboard's before anybody pressed anything", async () => {
    onAnIPad();
    open("/albums/1");
    const grid = await screen.findByRole("grid");
    expect(document.activeElement).not.toBe(grid);
  });

  it("opens its menu from its More button, and doesn't play", async () => {
    onAPhone();
    open("/albums/1");
    const row = rows(await screen.findByRole("grid"))[1]!;
    await userEvent.click(within(row).getByRole("button", { name: /^More for / }));
    expect(await screen.findByRole("menuitem", { name: "Play next" })).toBeTruthy();
    expect(audio().paused).toBe(true);
  });

  it("opens its menu when it is held, and doesn't play as the finger lifts", async () => {
    onAnIPad();
    open("/albums/1");
    const row = rows(await screen.findByRole("grid"))[1]!;
    await hold(row.querySelector("[data-title]")!);
    expect(screen.getByRole("menuitem", { name: "Play next" })).toBeTruthy();
    expect(audio().paused).toBe(true);
  });

  it("opens nothing when the finger moves on to scroll", async () => {
    onAnIPad();
    open("/albums/1");
    const row = rows(await screen.findByRole("grid"))[1]!;
    fireEvent.pointerDown(row, { ...finger, clientX: 20, clientY: 20 });
    fireEvent.pointerMove(row, { ...finger, clientX: 20, clientY: 60 });
    await act(() => new Promise((done) => setTimeout(done, HOLD)));
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("moves in its playlist by its handle", async () => {
    onAPhone();
    open("/playlists/1");
    const grid = await screen.findByRole("grid");
    const before = titles(grid);
    const handle = within(rows(grid)[0]!).getByLabelText(/^Move /);
    fireEvent.pointerDown(handle, { ...finger, clientY: 10 });
    fireEvent.pointerMove(window, { ...finger, clientY: 60 });
    fireEvent.pointerMove(window, { ...finger, clientY: 2 * 52 + 2 });
    fireEvent.pointerUp(window, { ...finger, buttons: 0, clientY: 2 * 52 + 2 });
    await waitFor(() => expect(titles(grid).slice(0, 2)).toEqual([before[1], before[0]]));
  });

  it("has no handle where the order isn't the listener's", async () => {
    onAPhone();
    open("/albums/1");
    expect(within(await screen.findByRole("grid")).queryByLabelText(/^Move /)).toBeNull();
  });
});

describe("a cover under a finger", () => {
  it("opens its menu when it is held, and stays on the page", async () => {
    onAnIPad();
    open("/albums");
    const cover = await waitFor(() => {
      const first = document.querySelector("[data-tile]");
      expect(first).toBeTruthy();
      return first!;
    });
    await hold(cover);
    expect(screen.getByRole("menu")).toBeTruthy();
    expect(window.location.hash).toBe("#/albums");
  });
});

describe("the window of a phone", () => {
  const tabs = () => screen.findByRole("navigation", { name: "Tabs" });
  const player = () => screen.getByRole("contentinfo", { name: "Player" });
  const playAnAlbum = async () => {
    open("/albums/1");
    await userEvent.click(await screen.findByRole("button", { name: "Play all" }));
  };

  it("has tabs in place of the sidebar", async () => {
    onAPhone();
    open("/");
    const all = within(await tabs())
      .getAllByRole("link")
      .map((tab) => tab.textContent);
    expect(all).toEqual(["Home", "Library", "Videos", "Downloads"]);
    expect(screen.queryByRole("navigation", { name: "Library" })).toBeNull();
  });

  it("keeps the sidebar on an iPad", async () => {
    onAnIPad();
    open("/");
    expect(await screen.findByRole("navigation", { name: "Library" })).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Tabs" })).toBeNull();
  });

  it("keeps the Library tab lit on the pages it leads to", async () => {
    onAPhone();
    open("/albums/1");
    const tab = within(await tabs()).getByRole("link", { name: "Library" });
    expect(tab.getAttribute("aria-current")).toBe("page");
  });

  it("reaches everything else the sidebar had from Library", async () => {
    onAPhone();
    localStorage.setItem("synthwaves.pins", '["favorites"]');
    const signOut = vi.fn(async () => undefined);
    open("/library", { signOut });
    const page = await screen.findByRole("main");
    for (const name of ["Playlists", "Artists", "Albums"]) within(page).getByRole("link", { name });
    await within(page).findByRole("link", { name: "Favorites" });
    within(page).getByRole("button", { name: "Upload music…" });
    await userEvent.click(within(page).getByRole("button", { name: "Sign out" }));
    expect(signOut).toHaveBeenCalled();
  });

  it("has a small player, which opens into the whole one and closes again", async () => {
    onAPhone();
    await playAnAlbum();
    expect(within(player()).queryByRole("button", { name: /Shuffle/ })).toBeNull();
    await userEvent.click(within(player()).getByRole("button", { name: "Now Playing" }));
    expect(screen.getByRole("region", { name: "Now Playing" })).toBeTruthy();
    for (const name of [/^Shuffle/, "Previous", "Next", /^Repeat/, "Queue", /Favorites$/])
      within(player()).getByRole("button", { name });
    expect(screen.queryByRole("navigation", { name: "Tabs" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Close Now Playing" }));
    expect(await tabs()).toBeTruthy();
  });

  it("leaves the volume to the phone's own buttons", async () => {
    onAPhone();
    await playAnAlbum();
    await userEvent.click(within(player()).getByRole("button", { name: "Now Playing" }));
    expect(screen.queryByRole("slider", { name: "Volume" })).toBeNull();
  });

  it("doesn't open at the queue a wide window left open", async () => {
    onAPhone();
    localStorage.setItem("synthwaves.queue-shown", "true");
    open("/");
    await tabs();
    expect(screen.queryByRole("complementary", { name: "Queue" })).toBeNull();
  });
});

describe("a film under a finger", () => {
  // jsdom makes no such address, and a film asks for one for its subtitles.
  beforeEach(
    () => void Object.assign(URL, { createObjectURL: () => "blob:subtitles", revokeObjectURL: () => undefined }),
  );

  it("hides and shows its controls with a tap, and plays on", async () => {
    onAPhone();
    open("/videos/7");
    const film = await waitFor(() => {
      const element = document.querySelector("video");
      expect(element).toBeTruthy();
      return element!;
    });
    // It says it plays once it has a length, as a real one does.
    fireEvent.play(film);
    await screen.findByRole("button", { name: "Pause" });
    const pause = vi.mocked(HTMLMediaElement.prototype.pause);
    pause.mockClear();
    fireEvent.click(film);
    expect(screen.queryByRole("button", { name: "Close video" })).toBeNull();
    fireEvent.click(film);
    expect(screen.getByRole("button", { name: "Close video" })).toBeTruthy();
    expect(pause).not.toHaveBeenCalled();
  });
});
