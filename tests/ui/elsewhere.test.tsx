import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeServer } from "../../scenes/fake";
import { App } from "../../src/app";
import { ServerProvider } from "../../src/lib/context";

Object.defineProperty(HTMLTrackElement.prototype, "track", {
  get(this: { mode?: object }) {
    return (this.mode ??= { mode: "disabled" });
  },
});

// What a Mac's web view has and jsdom doesn't.
const media = HTMLMediaElement.prototype as unknown as Record<string, unknown>;
const videos = HTMLVideoElement.prototype as unknown as Record<string, unknown>;
const page = document as unknown as Record<string, unknown>;
const film = () => document.querySelector("video")!;
const music = () => document.querySelector("audio")!;
const airPlay = () => screen.queryByRole("button", { name: /^AirPlay/ });
const float = (name = "Picture in picture") => screen.queryByRole("button", { name });
const picked = vi.fn();

const tell = (element: HTMLMediaElement, availability: string) =>
  fireEvent(element, Object.assign(new Event("webkitplaybacktargetavailabilitychanged"), { availability }));
const send = (element: HTMLMediaElement, away: boolean) => {
  Object.defineProperty(element, "webkitCurrentPlaybackTargetIsWireless", { value: away, configurable: true });
  fireEvent(element, new Event("webkitcurrentplaybacktargetiswirelesschanged"));
};
const land = () => {
  page.pictureInPictureElement = null;
  fireEvent(film(), new Event("leavepictureinpicture"));
};

async function open(path: string, different = {}) {
  window.location.hash = path;
  const server = fakeServer(different);
  render(
    <ServerProvider value={server}>
      <App />
    </ServerProvider>,
  );
  return server;
}
async function watch(path = "/videos/8") {
  const server = await open(path);
  await vi.waitFor(() => expect(film()).toBeTruthy());
  fireEvent.loadedMetadata(film());
  return server;
}
async function listen() {
  await open("/albums/1");
  await screen.findByRole("grid");
  await userEvent.keyboard("{Enter}");
  await screen.findByRole("contentinfo", { name: "Player" });
}

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(800);
  Element.prototype.scrollTo = () => undefined;
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockReturnValue();
  URL.createObjectURL = () => "blob:subtitles";
  URL.revokeObjectURL = () => undefined;
  picked.mockClear();
  media.webkitShowPlaybackTargetPicker = function (this: HTMLMediaElement) {
    picked(this.tagName);
  };
  page.pictureInPictureEnabled = true;
  page.pictureInPictureElement = null;
  videos.requestPictureInPicture = async function (this: HTMLVideoElement) {
    page.pictureInPictureElement = this;
    this.dispatchEvent(new Event("enterpictureinpicture"));
  };
  page.exitPictureInPicture = async () => land();
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.restoreAllMocks();
  delete media.webkitShowPlaybackTargetPicker;
  delete videos.requestPictureInPicture;
  for (const name of ["pictureInPictureEnabled", "pictureInPictureElement", "exitPictureInPicture"]) delete page[name];
});

describe("AirPlay for music", () => {
  it("has a button once there is something to play to", async () => {
    await listen();
    expect(airPlay()).toBeNull();
    tell(music(), "available");
    expect(airPlay()).toBeTruthy();
  });
  it("opens the system's list", async () => {
    await listen();
    tell(music(), "available");
    await userEvent.click(airPlay()!);
    expect(picked.mock.calls).toEqual([["AUDIO"]]);
  });
  it("is lit while the music plays there", async () => {
    await listen();
    tell(music(), "available");
    send(music(), true);
    expect(airPlay()!.getAttribute("aria-label")).toBe("AirPlay: on");
    send(music(), false);
    expect(airPlay()!.getAttribute("aria-label")).toBe("AirPlay");
  });
  it("stays through the moment WebKit looks again, and goes when there is nothing for long", async () => {
    await listen();
    tell(music(), "available");
    vi.useFakeTimers();
    tell(music(), "not-available");
    act(() => vi.advanceTimersByTime(1000));
    tell(music(), "available");
    act(() => vi.advanceTimersByTime(20_000));
    expect(airPlay()).toBeTruthy();
    tell(music(), "not-available");
    act(() => vi.advanceTimersByTime(20_000));
    expect(airPlay()).toBeNull();
  });
  it("has no button where the web view knows no AirPlay", async () => {
    delete media.webkitShowPlaybackTargetPicker;
    await listen();
    tell(music(), "available");
    expect(airPlay()).toBeNull();
  });
});

describe("AirPlay for a video", () => {
  it("sends the video, and says where it is", async () => {
    await watch();
    tell(film(), "available");
    await userEvent.click(airPlay()!);
    expect(picked.mock.calls).toEqual([["VIDEO"]]);
    send(film(), true);
    expect(screen.getByText("Playing over AirPlay")).toBeTruthy();
  });
});

describe("picture in picture", () => {
  it("floats the video from its button, and brings it back", async () => {
    await watch();
    await userEvent.click(float()!);
    expect(page.pictureInPictureElement).toBe(film());
    expect(screen.getByText("Playing in picture in picture")).toBeTruthy();
    await userEvent.click(float("Leave picture in picture")!);
    expect(page.pictureInPictureElement).toBeNull();
    expect(screen.queryByText("Playing in picture in picture")).toBeNull();
  });
  it("floats with P", async () => {
    await watch();
    await userEvent.keyboard("p");
    expect(page.pictureInPictureElement).toBe(film());
  });
  it("hears that the floating window was closed by its own button", async () => {
    await watch();
    await userEvent.keyboard("p");
    act(land);
    expect(float()).toBeTruthy();
  });
  it("gives the whole screen back", async () => {
    const server = await watch();
    await userEvent.keyboard("f");
    await screen.findByRole("button", { name: "Leave full screen" });
    await userEvent.keyboard("p");
    await vi.waitFor(async () => expect(await server.isFullScreen()).toBe(false));
    expect(page.pictureInPictureElement).toBe(film());
  });
  it("keeps its controls while it floats", async () => {
    await watch();
    await userEvent.keyboard("p");
    fireEvent.play(film());
    vi.useFakeTimers();
    fireEvent.mouseMove(film());
    act(() => vi.advanceTimersByTime(9000));
    expect(float("Leave picture in picture")).toBeTruthy();
  });
  // The next one is another element, which may not float by itself. It would play where nobody sees it.
  it("comes back at an episode's end and waits there", async () => {
    await watch("/videos/8");
    await userEvent.keyboard("p");
    fireEvent.ended(film());
    await act(async () => undefined);
    expect(page.pictureInPictureElement).toBeNull();
    expect(window.location.hash).toBe("#/videos/8");
  });
  it("ends when the video is closed", async () => {
    await watch();
    await userEvent.keyboard("p{Escape}");
    await vi.waitFor(() => expect(film()).toBeNull());
    expect(page.pictureInPictureElement).toBeNull();
  });
  it("has no button where the web view can't", async () => {
    page.pictureInPictureEnabled = false;
    await watch();
    expect(float()).toBeNull();
    await userEvent.keyboard("p");
    expect(page.pictureInPictureElement).toBeNull();
  });
});
