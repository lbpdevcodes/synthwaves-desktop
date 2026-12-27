import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeServer } from "../../scenes/fake";
import { App } from "../../src/app";
import { ServerProvider } from "../../src/lib/context";
import type { Server } from "../../src/lib/server";

const NOTHING: Record<string, unknown> = {
  "/web/home": { recent_songs: [], top_songs: [], continuing: [] },
  "/web/playlists": { playlists: [] },
  "/web/albums": { albums: [] },
  "/web/artists": { artists: [] },
  "/web/videos": { continuing: [], folders: [], movies: [] },
};

function open(path: string, server: Server) {
  window.location.hash = path;
  render(
    <ServerProvider value={server}>
      <App />
    </ServerProvider>,
  );
}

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

describe("a library with nothing in it", () => {
  const empty = () => {
    const server = fakeServer();
    const choose = vi.fn(async () => undefined);
    return {
      ...server,
      read: (async (path: string) => NOTHING[path] ?? server.read(path)) as Server["read"],
      uploads: { ...server.uploads, choose },
      choose,
    };
  };
  it.each(["/", "/albums", "/artists"])("offers to upload music on %s", async (path) => {
    const server = empty();
    open(path, server);
    const page = await screen.findByRole("main");
    await vi.waitFor(() => expect(page.querySelector("button")).toBeTruthy());
    await userEvent.click(page.querySelector("button")!);
    expect(server.choose).toHaveBeenCalledWith("files");
  });
  it("offers no such thing on Home when there is music nobody played yet", async () => {
    const server = empty();
    const read = (async (path: string) =>
      path === "/web/albums" ? fakeServer().read(path) : server.read(path)) as Server["read"];
    open("/", { ...server, read });
    await screen.findByText(/^Songs you play/);
    await act(() => new Promise((ok) => setTimeout(ok, 30)));
    expect(screen.getByRole("main").querySelector("button")).toBeNull();
  });
  it("says how videos are added, since the app can't", async () => {
    open("/videos", empty());
    expect((await screen.findByText(/^No videos yet/)).textContent).toContain("import_video");
  });
});

describe("a page that couldn't load", () => {
  it("says so in its heading when it has no other", async () => {
    const read = async () => Promise.reject({ kind: "offline" });
    open("/albums/1", fakeServer({ read }));
    expect(await screen.findByRole("heading", { name: "Couldn't load this album", level: 1 })).toBeTruthy();
  });
  // Opened with no connection, the app never heard one go.
  it("loads by itself when the connection is back", async () => {
    const server = fakeServer();
    let away = true;
    const read = (async (path: string) => {
      if (away) throw { kind: "offline" };
      return server.read(path);
    }) as Server["read"];
    open("/albums", { ...server, read });
    await screen.findByRole("alert");
    away = false;
    act(() => void window.dispatchEvent(new Event("online")));
    expect(await screen.findByRole("link", { name: "Test Tones, The Midnight Drive" })).toBeTruthy();
  });
});
