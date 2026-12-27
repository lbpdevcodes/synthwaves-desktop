import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeServer } from "../../scenes/fake";
import { App } from "../../src/app";
import { ServerProvider } from "../../src/lib/context";
import type { Server } from "../../src/lib/server";

Object.defineProperty(HTMLTrackElement.prototype, "track", {
  get(this: { mode?: object }) {
    return (this.mode ??= { mode: "disabled" });
  },
});

const film = () => document.querySelector("video")!;
const keys = (typed: string) => userEvent.keyboard(typed);
const heading = (name: string) => screen.findByRole("heading", { name, level: 1 });
const paused = new WeakMap<HTMLMediaElement, boolean>();
const lasts = (seconds: number) => Object.defineProperty(film(), "duration", { value: seconds, configurable: true });

async function watch(path: string, different: Partial<Server> = {}) {
  window.location.hash = path;
  const server = fakeServer({ change: vi.fn(async () => undefined), ...different });
  const page = render(
    <StrictMode>
      <ServerProvider value={server}>
        <App />
      </ServerProvider>
    </StrictMode>,
  );
  await vi.waitFor(() => expect(film()).toBeTruthy());
  Object.defineProperty(film(), "readyState", { value: 4, configurable: true });
  lasts(60);
  fireEvent.loadedMetadata(film());
  return { server, page };
}
const reach = (seconds: number) => {
  film().currentTime = seconds;
  fireEvent.timeUpdate(film());
};
const saved = (server: Server) =>
  vi
    .mocked(server.change)
    .mock.calls.filter(([, path]) => path.endsWith("/position"))
    .map(([, path, body]) => [path, (body as { position: number }).position]);

beforeEach(() => {
  localStorage.clear();
  window.location.hash = "";
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(800);
  Element.prototype.scrollTo = () => undefined;
  vi.spyOn(HTMLMediaElement.prototype, "paused", "get").mockImplementation(function (this: HTMLMediaElement) {
    return paused.get(this) ?? true;
  });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(async function (this: HTMLMediaElement) {
    paused.set(this, false);
    this.dispatchEvent(new Event("play"));
    this.dispatchEvent(new Event("playing"));
  });
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (this: HTMLMediaElement) {
    if (paused.get(this) ?? true) return;
    paused.set(this, true);
    this.dispatchEvent(new Event("pause"));
  });
  let made = 0;
  URL.createObjectURL = () => `blob:subtitles-${++made}`;
  URL.revokeObjectURL = () => undefined;
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.restoreAllMocks();
});

describe("a video's place", () => {
  it("is where it was left", async () => {
    await watch("/videos/8");
    expect(film().currentTime).toBe(20);
    expect(film().paused).toBe(false);
  });
  it("is saved every ten seconds, on pause and on closing", async () => {
    const { server } = await watch("/videos/7");
    reach(4);
    expect(saved(server)).toEqual([]);
    reach(11);
    reach(12);
    expect(saved(server)).toEqual([["/web/videos/7/position", 11]]);
    await keys(" ");
    expect(saved(server).at(-1)).toEqual(["/web/videos/7/position", 12]);
    film().currentTime = 15;
    await keys("{Escape}");
    await vi.waitFor(() => expect(film()).toBeNull());
    expect(saved(server).at(-1)).toEqual(["/web/videos/7/position", 15]);
  });
  it("is not overwritten when the video never opened", async () => {
    const { server } = await watch("/videos/8");
    Object.defineProperty(film(), "readyState", { value: 0, configurable: true });
    await keys("{Escape}");
    await vi.waitFor(() => expect(film()).toBeNull());
    expect(saved(server)).toEqual([]);
  });
});

describe("working a video", () => {
  it("skips with the arrows, and with the menu bar's Previous and Next", async () => {
    let choose: (item: string) => void = () => undefined;
    await watch("/videos/7", { onMenu: (hear) => ((choose = hear), () => undefined) });
    reach(20);
    await keys("{ArrowRight}");
    expect(film().currentTime).toBe(50);
    await keys("{ArrowRight}");
    expect(film().currentTime).toBe(60);
    await keys("{ArrowLeft}");
    expect(film().currentTime).toBe(50);
    act(() => choose("previous"));
    expect(film().currentTime).toBe(40);
    act(() => choose("toggle"));
    expect(film().paused).toBe(true);
    expect(document.querySelector("audio")!.paused).toBe(true);
  });
  it("plays and pauses with a click on the picture", async () => {
    await watch("/videos/7");
    await userEvent.click(film());
    expect(film().paused).toBe(true);
    await userEvent.click(film());
    expect(film().paused).toBe(false);
  });
  it("shares the music's volume", async () => {
    await watch("/videos/7");
    await keys("{ArrowDown}{ArrowDown}");
    expect(film().volume).toBeCloseTo(0.8);
    await keys("m");
    expect(film().volume).toBe(0);
  });
  it("hides its controls and the pointer at rest, and brings them back", async () => {
    await watch("/videos/7");
    const shown = () => screen.queryByRole("button", { name: "Close video" });
    vi.useFakeTimers();
    fireEvent.mouseMove(film());
    act(() => vi.advanceTimersByTime(3000));
    expect(shown()).toBeNull();
    fireEvent.mouseMove(film());
    expect(shown()).toBeTruthy();
    act(() => film().pause());
    act(() => vi.advanceTimersByTime(9000));
    expect(shown()).toBeTruthy();
  });
  it("fills the screen with F, and Escape leaves that before it closes the video", async () => {
    const { server } = await watch("/videos/7");
    await keys("f");
    expect(await server.isFullScreen()).toBe(true);
    await screen.findByRole("button", { name: "Leave full screen" });
    await keys("{Escape}");
    await vi.waitFor(async () => expect(await server.isFullScreen()).toBe(false));
    expect(film()).toBeTruthy();
    await keys("{Escape}");
    await vi.waitFor(() => expect(film()).toBeNull());
  });
  it("still hears the keys after the control that had the focus hides", async () => {
    await watch("/videos/7");
    vi.useFakeTimers();
    const forward = screen.getByRole("button", { name: "Forward 30 seconds" });
    act(() => forward.focus());
    fireEvent.mouseMove(film());
    fireEvent.click(forward);
    act(() => vi.advanceTimersByTime(3000));
    expect(screen.queryByRole("button", { name: "Forward 30 seconds" })).toBeNull();
    vi.useRealTimers();
    await keys("{Escape}");
    await vi.waitFor(() => expect(film()).toBeNull());
  });
  it("keeps the whole screen for the next episode, and gives it back after that one", async () => {
    const { server } = await watch("/videos/8");
    await keys("f");
    fireEvent.ended(film());
    await screen.findByText("Static");
    await act(() => new Promise((ok) => setTimeout(ok, 30)));
    expect(await server.isFullScreen()).toBe(true);
    await keys("{Escape}");
    await vi.waitFor(async () => expect(await server.isFullScreen()).toBe(false));
    expect(film()).toBeTruthy();
  });
  it("gives the screen back when it closes", async () => {
    const { server } = await watch("/videos/7");
    await keys("f");
    await keys("{Control>}5{/Control}");
    await heading("Videos");
    await vi.waitFor(async () => expect(await server.isFullScreen()).toBe(false));
  });
  it("goes on to the next episode at the end", async () => {
    await watch("/videos/8");
    fireEvent.ended(film());
    await vi.waitFor(() => expect(window.location.hash).toBe("#/videos/9"));
    expect(await screen.findByText("Static")).toBeTruthy();
  });
});

describe("a video's subtitles", () => {
  const texts = () => [...document.querySelectorAll("track")].map(({ label, track }) => [label, track.mode]);

  it("can be changed, turned off, and stay so for the next video", async () => {
    const { page } = await watch("/videos/7");
    await vi.waitFor(() => expect(texts()).toEqual([["English", "showing"]]));
    await userEvent.click(screen.getByRole("button", { name: "Subtitles" }));
    expect(document.activeElement).toBe(screen.getByRole("menuitemradio", { name: "English" }));
    await userEvent.click(screen.getByRole("menuitemradio", { name: "French" }));
    await vi.waitFor(() => expect(texts()).toEqual([["French", "showing"]]));
    page.unmount();
    await watch("/videos/8");
    await vi.waitFor(() => expect(texts()).toEqual([["French", "showing"]]));
    await keys("c");
    expect(texts()).toEqual([]);
  });
});

describe("closing a video", () => {
  it("reads the lists again only once its place is saved", async () => {
    const done: (() => void)[] = [];
    const read = vi.fn(fakeServer().read);
    window.location.hash = "/shows/1";
    const server = {
      read: read as Server["read"],
      change: () => new Promise<undefined>((ok) => done.push(() => ok(undefined))),
    };
    render(
      <ServerProvider value={fakeServer(server)}>
        <App />
      </ServerProvider>,
    );
    await userEvent.click(await screen.findByRole("button", { name: /^Continue/ }));
    await vi.waitFor(() => expect(film()).toBeTruthy());
    Object.defineProperty(film(), "readyState", { value: 4, configurable: true });
    fireEvent.loadedMetadata(film());
    film().currentTime = 33;
    await keys(" ");
    await keys("{Escape}");
    await heading("Signal Lost");
    const shows = () => read.mock.calls.filter(([path]) => path === "/web/shows/1").length;
    await act(() => new Promise((ok) => setTimeout(ok, 30)));
    const before = shows();
    done.forEach((finished) => finished());
    await vi.waitFor(() => expect(shows()).toBe(before + 1));
  });
  it("goes to the videos when there is no page before it", async () => {
    window.history.replaceState(null, "");
    await watch("/videos/7");
    const back = vi.spyOn(window.history, "go");
    await keys("{Escape}");
    await heading("Videos");
    expect(back).not.toHaveBeenCalled();
  });
});

describe("a video in trouble", () => {
  it("never lets Space start the music behind it while it loads", async () => {
    window.location.hash = "/albums/1";
    render(
      <ServerProvider
        value={fakeServer({ stream: async (kind) => (kind === "song" ? "/song.mp3" : new Promise(() => undefined)) })}
      >
        <App />
      </ServerProvider>,
    );
    await screen.findByRole("grid");
    await keys("{Enter}");
    const music = document.querySelector("audio")!;
    await vi.waitFor(() => expect(music.paused).toBe(false));
    await keys(" ");
    expect(music.paused).toBe(true);
    act(() => void (window.location.hash = "/videos/7"));
    await screen.findByText("Loading…");
    await keys(" ");
    expect(music.paused).toBe(true);
  });
  it("gets a new link when the old one ran out, at the same place", async () => {
    let links = 0;
    await watch("/videos/7", { stream: async () => `/video-${++links}.mp4` });
    const before = film().src;
    reach(30);
    fireEvent.error(film());
    await vi.waitFor(() => expect(film().src).not.toBe(before));
    film().currentTime = 0;
    fireEvent.loadedMetadata(film());
    expect(film().currentTime).toBe(30);
  });
  it("keeps its place while the new link loads, when WebKit says it is at 0", async () => {
    let links = 0;
    const { server } = await watch("/videos/7", { stream: async () => `/video-${++links}.mp4` });
    const before = film().src;
    reach(40);
    fireEvent.error(film());
    await vi.waitFor(() => expect(film().src).not.toBe(before));
    Object.defineProperty(film(), "readyState", { value: 0, configurable: true });
    reach(0);
    Object.defineProperty(film(), "readyState", { value: 1, configurable: true });
    fireEvent.loadedMetadata(film());
    expect(film().currentTime).toBe(40);
    expect(saved(server).map(([, at]) => at)).toEqual([40]);
  });
  it("says so when it fails again there, and can be tried again", async () => {
    await watch("/videos/7");
    fireEvent.error(film());
    await act(async () => undefined);
    fireEvent.error(film());
    expect((await screen.findByRole("alert")).textContent).toContain("play");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("a show", () => {
  it("offers the episode left part way, and one season at a time", async () => {
    window.location.hash = "/shows/1";
    render(
      <ServerProvider value={fakeServer()}>
        <App />
      </ServerProvider>,
    );
    await heading("Signal Lost");
    expect(screen.getByRole("link", { name: /^Pilot, Episode 1, 1 min left/ })).toBeTruthy();
    expect(screen.queryByRole("link", { name: /^Return/ })).toBeNull();
    await userEvent.click(screen.getByRole("radio", { name: "Season 2" }));
    expect(await screen.findByRole("link", { name: /^Return/ })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Continue season 1, episode 1" }));
    await vi.waitFor(() => expect(window.location.hash).toBe("#/videos/8"));
  });
});

describe("Now Playing", () => {
  it("opens over the page from the cover or a key, and closes with Escape", async () => {
    window.location.hash = "/albums/1";
    render(
      <ServerProvider value={fakeServer()}>
        <App />
      </ServerProvider>,
    );
    await screen.findByRole("grid");
    await keys("{Enter}");
    await userEvent.click(await screen.findByRole("button", { name: "Now Playing" }));
    const view = screen.getByRole("region", { name: "Now Playing" });
    expect(view.textContent).toContain("First Tone");
    await keys("{Escape}");
    expect(screen.queryByRole("region", { name: "Now Playing" })).toBeNull();
    await keys("{Control>}0{/Control}");
    expect(screen.getByRole("region", { name: "Now Playing" })).toBeTruthy();
    await keys("{Control>}5{/Control}");
    await heading("Videos");
    expect(screen.queryByRole("region", { name: "Now Playing" })).toBeNull();
  });
});
