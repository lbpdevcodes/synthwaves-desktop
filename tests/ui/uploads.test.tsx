import { StrictMode } from "react";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fakeServer } from "../../scenes/fake";
import { App } from "../../src/app";
import { ServerProvider } from "../../src/lib/context";
import type { HearsUploads, Upload, UploadProgress } from "../../src/lib/server";

const panel = () => screen.findByRole("region", { name: "Uploads" });
const upload = (id: number, progress: UploadProgress): Upload => ({ id, name: `song ${id}.mp3`, progress });
const waiting = (id: number) => upload(id, { kind: "waiting" });
const sending = (id: number, percent: number) => upload(id, { kind: "sending", percent });
const done = (id: number, already_there = false) => upload(id, { kind: "done", already_there });
const failed = (id: number, kind: string) => upload(id, { kind: "failed", error: { kind } });

// The window, with uploads worked by the test.
function open({ before = [] }: { before?: Upload[] | Promise<Upload[]> } = {}) {
  const ears = new Set<HearsUploads>();
  const uploads = {
    all: vi.fn(async () => before),
    choose: vi.fn(async () => undefined),
    again: vi.fn(async () => undefined),
    stop: vi.fn(async () => undefined),
    clear: vi.fn(async () => undefined),
    hear: (ear: HearsUploads) => {
      ears.add(ear);
      return () => void ears.delete(ear);
    },
  };
  let menu: (item: string) => void = () => undefined;
  // jsdom has no text tracks, so a video opened here waits for its subtitles.
  const subtitles = () => new Promise<string>(() => undefined);
  const server = fakeServer({ uploads, subtitles, onMenu: (hear) => ((menu = hear), () => undefined) });
  const read = vi.spyOn(server, "read");
  render(
    <StrictMode>
      <ServerProvider value={server}>
        <App />
      </ServerProvider>
    </StrictMode>,
  );
  const say = (tell: (ear: HearsUploads) => void) => act(() => ears.forEach(tell));
  return {
    uploads,
    read,
    ears,
    press: (item: string) => act(() => menu(item)),
    hears: (going: boolean, ...changed: Upload[]) => say((ear) => ear.changed({ going, uploads: changed })),
    drags: (over: boolean) => say((ear) => ear.dropping(over)),
    findsNothing: () => say((ear) => ear.nothing()),
  };
}

beforeEach(() => {
  localStorage.clear();
  window.location.hash = "/albums";
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(800);
  Element.prototype.scrollTo = () => undefined;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const ready = () => screen.findByRole("heading", { name: "Albums", level: 1 });

it("music is chosen from the sidebar, with a key, or from the menu", async () => {
  const { uploads, press } = open();
  await ready();
  await userEvent.click(screen.getByRole("button", { name: "Upload music…" }));
  await userEvent.keyboard("{Control>}o{/Control}");
  press("upload_folder");
  expect(uploads.choose.mock.calls).toEqual([["files"], ["files"], ["folders"]]);
});

it("nothing about uploads shows until there is one", async () => {
  open();
  await ready();
  expect(screen.queryByRole("region", { name: "Uploads" })).toBeNull();
});

it("each file says how far it is", async () => {
  const { hears } = open();
  await ready();
  hears(true, done(1), done(2, true), sending(3, 40), waiting(4));
  const rows = within(await panel()).getAllByRole("listitem");
  expect(rows.map((row) => row.textContent)).toEqual([
    "song 1.mp3Uploaded",
    "song 2.mp3Already in your library",
    "song 3.mp340%",
    "song 4.mp3Waiting",
  ]);
  expect(within(rows[2]!).getByRole("progressbar", { name: "song 3.mp3" }).getAttribute("aria-valuenow")).toBe("40");
  expect(within(await panel()).getByRole("heading").textContent).toBe("Uploading 3 of 4");
});

it("a file that arrived whole is being added, not stuck at 100%", async () => {
  const { hears } = open();
  await ready();
  hears(true, sending(1, 100));
  expect(within(await panel()).getByRole("listitem").textContent).toBe("song 1.mp3Adding to your library");
});

it("a failed file says why, and can be tried again", async () => {
  const { uploads, hears } = open();
  await ready();
  hears(false, done(1), failed(2, "not_music"));
  const shown = within(await panel());
  expect(shown.getByRole("heading").textContent).toBe("1 of 2 couldn't be uploaded");
  expect(shown.getByText(/isn't music this app can read/)).toBeTruthy();
  await userEvent.click(shown.getByRole("button", { name: "Try again" }));
  expect(uploads.again).toHaveBeenCalledOnce();
});

it("uploading can be stopped, and go on", async () => {
  const { uploads, hears } = open();
  await ready();
  hears(true, sending(1, 10), waiting(2));
  await userEvent.click(within(await panel()).getByRole("button", { name: "Stop" }));
  expect(uploads.stop).toHaveBeenCalledOnce();
  hears(false, waiting(1));
  const shown = within(await panel());
  expect(shown.getByRole("heading").textContent).toBe("Stopped, with 2 songs to go");
  await userEvent.click(shown.getByRole("button", { name: "Go on" }));
  expect(uploads.again).toHaveBeenCalledOnce();
});

it("closing it clears it, once nothing is on its way", async () => {
  const { uploads, hears } = open();
  await ready();
  hears(true, sending(1, 10));
  expect(within(await panel()).queryByRole("button", { name: "Close" })).toBeNull();
  hears(false, done(1));
  expect(within(await panel()).getByRole("heading").textContent).toBe("1 song uploaded");
  await userEvent.click(within(await panel()).getByRole("button", { name: "Close" }));
  expect(uploads.clear).toHaveBeenCalledOnce();
  expect(screen.queryByRole("region", { name: "Uploads" })).toBeNull();
});

it("the list folds away, and the count stays", async () => {
  const { hears } = open();
  await ready();
  hears(true, sending(1, 10));
  await userEvent.click(within(await panel()).getByRole("button", { name: "Hide files" }));
  expect(within(await panel()).queryByRole("listitem")).toBeNull();
  expect(within(await panel()).getByRole("heading").textContent).toBe("Uploading 1 of 1");
  await userEvent.click(within(await panel()).getByRole("button", { name: "Show files" }));
  expect(within(await panel()).getByRole("listitem")).toBeTruthy();
});

it("the lists are read again once, when all of them are through", async () => {
  const { read, hears } = open();
  await ready();
  const reads = () => read.mock.calls.filter(([path]) => path === "/web/albums").length;
  const before = reads();
  hears(true, done(1), sending(2, 10));
  hears(true, done(2));
  expect(reads()).toBe(before);
  hears(false);
  await vi.waitFor(() => expect(reads()).toBe(before + 1));
  hears(false);
  expect(reads()).toBe(before + 1);
});

it("a page opened while files go up shows them, and goes on hearing", async () => {
  const { hears } = open({ before: [done(1), sending(2, 10)] });
  await ready();
  expect(within(await panel()).getAllByRole("listitem")).toHaveLength(2);
  hears(true, sending(2, 60));
  expect(within(await panel()).getByText("60%")).toBeTruthy();
});

it("what was asked for at the start never undoes what was heard since", async () => {
  let answer: (before: Upload[]) => void = () => undefined;
  const { hears } = open({ before: new Promise<Upload[]>((resolve) => (answer = resolve)) });
  await ready();
  hears(true, sending(1, 60));
  await act(async () => answer([sending(1, 10), waiting(2)]));
  const rows = within(await panel()).getAllByRole("listitem");
  expect(rows.map((row) => row.textContent)).toEqual(["song 1.mp360%", "song 2.mp3Waiting"]);
});

it("the panel stays off an open video, and is back after it", async () => {
  const { hears } = open();
  await ready();
  hears(true, sending(1, 10));
  await panel();
  act(() => void (window.location.hash = "/videos/7"));
  await vi.waitFor(() => expect(screen.queryByRole("region", { name: "Uploads" })).toBeNull());
  act(() => void (window.location.hash = "/albums"));
  expect(within(await panel()).getByText("10%")).toBeTruthy();
});

it("files held over the window are told where to go", async () => {
  const { drags } = open();
  await ready();
  drags(true);
  expect(screen.getByText("Drop music to upload it")).toBeTruthy();
  drags(false);
  expect(screen.queryByText("Drop music to upload it")).toBeNull();
});

it("choosing nothing it can take says so", async () => {
  const { findsNothing } = open();
  await ready();
  findsNothing();
  expect(screen.getByRole("status").textContent).toMatch(/no music/i);
});

it("a sign-in that ended while uploading leads to signing in", async () => {
  const { hears, ears } = open();
  await ready();
  hears(false, failed(1, "signed_out"));
  expect(await screen.findByText(/Your sign-in has ended/)).toBeTruthy();
  expect(ears.size).toBe(0);
});
