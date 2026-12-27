import { StrictMode } from "react";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeServer } from "../../scenes/fake";
import { App } from "../../src/app";
import { ServerProvider } from "../../src/lib/context";
import type { Server } from "../../src/lib/server";

const open = (different: Partial<Server> = {}) =>
  render(
    // As the window does. It runs each effect's clean-up once at the start, which can hide a dead router.
    <StrictMode>
      <ServerProvider value={fakeServer(different)}>
        <App />
      </ServerProvider>
    </StrictMode>,
  );
const at = async (path: string, different: Partial<Server> = {}) => {
  window.location.hash = path;
  open(different);
  return screen.findByRole("grid");
};
const audio = () => document.querySelector("audio")!;
const playing = (song: number) => vi.waitFor(() => expect(audio().src).toContain(`song-${song}.mp3`));
const keys = (typed: string) => userEvent.keyboard(typed);

beforeEach(() => {
  localStorage.clear();
  window.location.hash = "";
  // A window with a size, so that lists draw the rows in it.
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
});

// jsdom has no text tracks. WebKit starts one added by script switched off, as here.
Object.defineProperty(HTMLTrackElement.prototype, "track", { value: { mode: "disabled" } });

describe("signing in", () => {
  it("opens the library with the right password", async () => {
    const signIn = vi.fn(async () => "https://music.example.com");
    open({ signedIn: async () => null, signIn });
    await userEvent.type(await screen.findByLabelText("Server"), "music.example.com");
    await userEvent.type(await screen.findByLabelText("Email address"), "ann@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "neon{Enter}");
    expect(signIn).toHaveBeenCalledWith("music.example.com", "ann@example.com", "neon");
    expect(await screen.findByRole("navigation", { name: "Library" })).toBeTruthy();
  });

  // Signs in on the page as it is, with the server named only if it isn't filled in already.
  const signInTo = async (server?: string) => {
    const field = await screen.findByLabelText("Server");
    if (server) {
      await userEvent.clear(field);
      await userEvent.type(field, server);
    }
    await userEvent.type(screen.getByLabelText("Email address"), "ann@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "neon{Enter}");
    await screen.findByRole("navigation", { name: "Library" });
  };
  const server = () => screen.findByLabelText<HTMLInputElement>("Server");

  it("asks a new computer for its server, and offers the last one after that", async () => {
    open({ signedIn: async () => null });
    expect((await server()).value).toBe("");
    await signInTo("music.example.com");
    cleanup();
    open({ signedIn: async () => null });
    expect((await server()).value).toBe("https://music.example.com");
  });

  it("offers the server of a sign-in from before servers were asked for", async () => {
    open({ signedIn: async () => "https://synthwaves.fm" });
    await userEvent.click(await screen.findByRole("button", { name: "Sign out" }));
    expect((await server()).value).toBe("https://synthwaves.fm");
  });

  it("takes nothing of one server's library to another", async () => {
    localStorage.setItem("synthwaves.server", "https://one.example.com");
    localStorage.setItem("synthwaves.queue", "{}");
    localStorage.setItem("synthwaves.pins", "[1]");
    localStorage.setItem("synthwaves.volume", "0.5");
    window.location.hash = "/albums/1";
    open({ signedIn: async () => null });
    await signInTo("other.example.com");
    expect(localStorage.getItem("synthwaves.queue")).toBeNull();
    expect(localStorage.getItem("synthwaves.pins")).toBeNull();
    expect(localStorage.getItem("synthwaves.volume")).toBe("0.5");
    expect(window.location.hash).not.toContain("albums");
  });

  it("keeps the pinned playlists when the server is the same", async () => {
    localStorage.setItem("synthwaves.server", "https://music.example.com");
    localStorage.setItem("synthwaves.pins", "[1]");
    open({ signedIn: async () => null });
    await signInTo();
    expect(localStorage.getItem("synthwaves.pins")).toBe("[1]");
  });

  it("keeps the pinned playlists of somebody who stays signed in", async () => {
    localStorage.setItem("synthwaves.pins", "[1]");
    open({ signedIn: async () => "https://synthwaves.fm" });
    await screen.findByRole("navigation", { name: "Library" });
    expect(localStorage.getItem("synthwaves.pins")).toBe("[1]");
  });

  it.each([
    ["not_an_address", "music.example.com"],
    ["not_a_server", "no synthwaves server"],
  ])("says what is wrong with the server: %s", async (kind, words) => {
    localStorage.setItem("synthwaves.server", "https://music.example.com");
    open({ signedIn: async () => null, signIn: () => Promise.reject({ kind }) });
    await userEvent.type(await screen.findByLabelText("Email address"), "ann@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "neon{Enter}");
    expect((await screen.findByRole("alert")).textContent).toContain(words);
  });

  it("says what was wrong and keeps the email address", async () => {
    open({ signedIn: async () => null, signIn: () => Promise.reject({ kind: "wrong_password" }) });
    await userEvent.type(await screen.findByLabelText("Server"), "music.example.com");
    await userEvent.type(await screen.findByLabelText("Email address"), "ann@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "no{Enter}");
    expect((await screen.findByRole("alert")).textContent).toContain("don't match");
    expect((screen.getByLabelText("Email address") as HTMLInputElement).value).toBe("ann@example.com");
  });

  it("comes back, saying why, when the session has ended", async () => {
    open({ read: () => Promise.reject({ kind: "signed_out" }) });
    expect((await screen.findByRole("alert")).textContent).toContain("sign-in has ended");
  });

  it("signs out from the menu bar, forgets the queue, and says when the server wasn't told", async () => {
    let choose: (item: string) => void = () => undefined;
    window.location.hash = "/albums/1";
    open({ signOut: () => Promise.reject({ kind: "offline" }), onMenu: (hear) => ((choose = hear), () => undefined) });
    await userEvent.dblClick(await screen.findByText("First Tone"));
    act(() => choose("sign_out"));
    expect(await screen.findByLabelText("Password")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("Signed out here");
    expect(localStorage.getItem("synthwaves.queue")).toBeNull();
  });

  // Only a Mac has the menu bar.
  it("signs out from the window where there is no menu bar, and falls silent", async () => {
    await at("/albums/1");
    await keys("{Enter}");
    await playing(1);
    const sounding = audio();
    vi.mocked(HTMLMediaElement.prototype.pause).mockClear();
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByLabelText("Password")).toBeTruthy();
    expect(vi.mocked(HTMLMediaElement.prototype.pause).mock.contexts).toContain(sounding);
  });

  it("doesn't go back into the pages of the sign-in before", async () => {
    await at("/albums/1");
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await userEvent.type(await screen.findByLabelText("Email address"), "ann@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "neon{Enter}");
    await screen.findByRole("heading", { name: "Home", level: 1 });
    await keys("{Control>}[[{/Control}");
    await new Promise((rest) => setTimeout(rest, 100));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Home");
  });
});

describe("a list of songs", () => {
  it("chooses with a click and plays with a double click", async () => {
    const table = await at("/albums/1");
    await userEvent.click(within(table).getByText("Second Tone"));
    expect(table.querySelector("[aria-selected=true]")?.textContent).toContain("Second Tone");
    expect(audio().src).toBe("");
    await userEvent.dblClick(within(table).getByText("Second Tone"));
    await playing(2);
  });

  it("is ready for the arrows and Return as soon as it opens", async () => {
    await at("/albums/1");
    await keys("{ArrowDown}{Enter}");
    await playing(2);
  });

  it("stops at its ends", async () => {
    const table = await at("/albums/1");
    await keys("{ArrowUp}{ArrowUp}");
    expect(table.querySelector("[aria-selected=true]")?.textContent).toContain("First Tone");
    await keys("{ArrowDown}{ArrowDown}{ArrowDown}");
    expect(table.querySelector("[aria-selected=true]")?.textContent).toContain("Second Tone");
  });
});

describe("the player", () => {
  it("plays an album through, and stops after its last song", async () => {
    await at("/albums/2");
    await keys("{Enter}");
    for (const song of [3, 4, 5]) {
      await playing(song);
      audio().pause();
      act(() => void audio().dispatchEvent(new Event("ended")));
    }
    expect(audio().src).toContain("song-5.mp3");
    expect(await screen.findByRole("button", { name: "Play" })).toBeTruthy();
  });

  it("repeats a song, or the whole queue", async () => {
    await at("/albums/1");
    await keys("{ArrowDown}{Enter}");
    await playing(2);
    await userEvent.click(screen.getByRole("button", { name: "Repeat: off" }));
    act(() => void audio().dispatchEvent(new Event("ended")));
    await playing(1);
    await userEvent.click(screen.getByRole("button", { name: "Repeat: all" }));
    act(() => void audio().dispatchEvent(new Event("ended")));
    await act(async () => undefined);
    expect(audio().src).toContain("song-1.mp3");
    expect(screen.getByRole("button", { name: "Repeat: one song" })).toBeTruthy();
  });

  it("works from the keys, but leaves Space to a field", async () => {
    await at("/albums/1");
    await keys("{Enter}");
    await playing(1);
    await keys("{Control>}{ArrowRight}{/Control}");
    await playing(2);
    await keys(" ");
    expect(await screen.findByRole("button", { name: "Play" })).toBeTruthy();
    await keys("{Control>}f{/Control}a b");
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("a b");
    expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
  });

  it("keeps the volume for next time, and mutes and comes back", async () => {
    await at("/albums/1");
    await keys("{Enter}{Control>}{ArrowDown}{ArrowDown}{/Control}");
    expect((screen.getByRole("slider", { name: "Volume" }) as HTMLInputElement).value).toBe("0.8");
    await userEvent.click(screen.getByRole("button", { name: "Mute" }));
    expect(audio().volume).toBe(0);
    await userEvent.click(screen.getByRole("button", { name: "Unmute" }));
    cleanup();
    await at("/albums/1");
    expect((screen.getByRole("slider", { name: "Volume" }) as HTMLInputElement).value).toBe("0.8");
  });

  it("turns the heart at once, and back when the server never took it", async () => {
    let refuse: (error: unknown) => void = () => undefined;
    await at("/albums/1", { change: () => new Promise((_, reject) => (refuse = reject)) });
    await keys("{Enter}");
    await userEvent.click(await screen.findByRole("button", { name: "Add to Favorites" }));
    expect(await screen.findByRole("button", { name: "Remove from Favorites" })).toBeTruthy();
    refuse({ kind: "offline" });
    expect(await screen.findByRole("button", { name: "Add to Favorites" })).toBeTruthy();
  });

  it("says why a song won't play", async () => {
    await at("/albums/1", { stream: () => Promise.reject({ kind: "not_found" }) });
    await keys("{Enter}");
    expect((await screen.findByRole("alert")).textContent).toContain("file is missing");
  });

  it("records a play once half the song was heard", async () => {
    const change = vi.fn(async () => undefined);
    await at("/albums/1", { change });
    await keys("{Enter}");
    await playing(1);
    Object.defineProperty(audio(), "duration", { value: 20 });
    for (const time of [9, 11, 12]) {
      audio().currentTime = time;
      act(() => void audio().dispatchEvent(new Event("timeupdate")));
    }
    expect(change.mock.calls).toEqual([["POST", "/web/plays", { track_id: 1 }]]);
  });

  it("shows the queue, and plays from it", async () => {
    await at("/albums/2");
    await keys("{Enter}");
    await userEvent.click(screen.getByRole("button", { name: "Queue" }));
    const queue = await screen.findByRole("grid", { name: "Queue" });
    await userEvent.dblClick(within(queue).getByText("Short Three"));
    await playing(5);
  });
});

describe("getting around", () => {
  it("goes to a section by its number, and back and forward", async () => {
    await at("/albums/1");
    await keys("{Control>}2{/Control}");
    expect(await screen.findByRole("heading", { name: "Playlists", level: 1 })).toBeTruthy();
    await keys("{Control>}[[{/Control}");
    expect(await screen.findByRole("heading", { name: "Test Tones", level: 1 })).toBeTruthy();
    await keys("{Control>}]{/Control}");
    expect(await screen.findByRole("heading", { name: "Playlists", level: 1 })).toBeTruthy();
  });

  it("comes back to the row that was chosen, and to where the page was scrolled", async () => {
    // jsdom has no scrolling, and the lists ask for some.
    Element.prototype.scrollTo = function (this: Element, to?: ScrollToOptions | number) {
      this.scrollTop = typeof to === "object" ? (to.top ?? 0) : 0;
    } as typeof Element.prototype.scrollTo;
    await at("/playlists/1");
    await keys("{ArrowDown}{ArrowDown}");
    const page = screen.getByRole("main");
    page.scrollTop = 40;
    page.dispatchEvent(new Event("scroll"));
    await keys("{Control>}2{/Control}");
    await screen.findByRole("heading", { name: "Playlists", level: 1 });
    expect(screen.getByRole("main").scrollTop).toBe(0);
    await keys("{Control>}[[{/Control}");
    const table = await screen.findByRole("grid");
    expect(table.querySelector("[aria-selected=true]")?.getAttribute("aria-rowindex")).toBe("3");
    expect(screen.getByRole("main").scrollTop).toBe(40);
  });

  it("is ready for the arrows as soon as a section opens", async () => {
    open();
    await screen.findByRole("navigation", { name: "Library" });
    await keys("{Control>}4{/Control}");
    await screen.findByRole("link", { name: /^Test Tones,/ });
    await keys("{ArrowRight}{Enter}");
    expect(await screen.findByRole("heading", { name: "Short Tones", level: 1 })).toBeTruthy();
  });

  it("chooses no row in a list nobody has touched", async () => {
    open();
    const table = await screen.findByRole("grid", { name: "Played recently" });
    expect(table.querySelector("[aria-selected=true]")).toBeNull();
    table.focus();
    await vi.waitFor(() => expect(table.querySelector("[aria-selected=true]")).toBeTruthy());
  });

  it("offers Back and Forward only where there is somewhere to go", async () => {
    open();
    const back = await screen.findByRole("button", { name: "Back" });
    expect((back as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getByRole("link", { name: "Albums" }));
    expect((back as HTMLButtonElement).disabled).toBe(false);
    await userEvent.click(back);
    await vi.waitFor(() => expect((back as HTMLButtonElement).disabled).toBe(true));
    expect((screen.getByRole("button", { name: "Forward" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("moves between covers with the arrows and opens one with Return", async () => {
    window.location.hash = "/albums";
    open();
    (await screen.findByRole("link", { name: /^Test Tones,/ })).focus();
    await keys("{ArrowRight}{Enter}");
    expect(await screen.findByRole("heading", { name: "Short Tones", level: 1 })).toBeTruthy();
  });

  it("finds as you type, and keeps the words in the field", async () => {
    open();
    await userEvent.type(await screen.findByRole("searchbox"), "harbour");
    expect(await screen.findByRole("link", { name: /^Neon Harbour/ })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("searchbox"));
  });

  it("stays where you went, though you had just typed in the search field", async () => {
    open();
    await userEvent.type(await screen.findByRole("searchbox"), "harbour");
    await keys("{Control>}2{/Control}");
    await new Promise((rest) => setTimeout(rest, 250));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Playlists");
  });

  it("goes back from what it found to the page before, with the field still in use", async () => {
    await at("/albums/2");
    await userEvent.type(screen.getByRole("searchbox"), "harbour");
    await screen.findByRole("heading", { name: /Results for/, level: 1 });
    await keys("{Control>}[[{/Control}");
    expect(await screen.findByRole("heading", { name: "Short Tones", level: 1 })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /Results for/ })).toBeNull();
    expect(screen.getByRole<HTMLInputElement>("searchbox").value).toBe("");
  });

  it("hands the arrows to the page when a key leaves the search field", async () => {
    open();
    await userEvent.type(await screen.findByRole("searchbox"), "harbour");
    await screen.findByRole("heading", { name: /Results for/, level: 1 });
    await keys("{Control>}4{/Control}");
    await screen.findByRole("link", { name: /^Test Tones,/ });
    await keys("{ArrowRight}{Enter}");
    expect(await screen.findByRole("heading", { name: "Short Tones", level: 1 })).toBeTruthy();
  });

  it("fills the field again on going forward to what it found", async () => {
    await at("/albums/2");
    await userEvent.type(screen.getByRole("searchbox"), "harbour");
    await screen.findByRole("heading", { name: /Results for/, level: 1 });
    await keys("{Control>}[[{/Control}");
    await screen.findByRole("heading", { name: "Short Tones", level: 1 });
    await keys("{Control>}]]{/Control}");
    await screen.findByRole("heading", { name: /Results for/, level: 1 });
    expect(screen.getByRole<HTMLInputElement>("searchbox").value).toBe("harbour");
  });

  it("keeps the field in use when its words are cleared to type others", async () => {
    await at("/albums/2");
    const field = screen.getByRole<HTMLInputElement>("searchbox");
    await userEvent.type(field, "harbour");
    await screen.findByRole("heading", { name: /Results for/, level: 1 });
    await userEvent.clear(field);
    await screen.findByRole("heading", { name: "Short Tones", level: 1 });
    expect(document.activeElement).toBe(field);
  });

  it("pins a playlist to the sidebar for next time", async () => {
    await at("/playlists/3");
    const sidebar = () => screen.getByRole("navigation", { name: "Library" });
    expect(within(sidebar()).queryByRole("link", { name: /warped/ })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Pin to sidebar" }));
    expect(within(sidebar()).getByRole("link", { name: /warped/ })).toBeTruthy();
    cleanup();
    await at("/playlists/3");
    expect(await within(sidebar()).findByRole("link", { name: /warped/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Unpin from sidebar" })).toBeTruthy();
  });

  it("widens the sidebar from the keyboard, within limits", async () => {
    open();
    const edge = await screen.findByRole("separator", { name: "Sidebar width" });
    edge.focus();
    const width = () => Number(edge.getAttribute("aria-valuenow"));
    const before = width();
    await keys("{ArrowRight}");
    expect(width()).toBeGreaterThan(before);
    for (let i = 0; i < 40; i++) await keys("{ArrowLeft}");
    expect(width()).toBe(180);
  });

  it("opens a video with its subtitles, and stops the music", async () => {
    vi.stubGlobal(
      "URL",
      Object.assign(URL, { createObjectURL: () => "blob:subtitles", revokeObjectURL: () => undefined }),
    );
    await at("/albums/1");
    await keys("{Enter}");
    await playing(1);
    await keys("{Control>}5{/Control}");
    await userEvent.click(await screen.findByRole("link", { name: /A Test Pattern/ }));
    await vi.waitFor(() => expect(document.querySelector("video")?.src).toContain("video-7.mp4"));
    await vi.waitFor(() => expect(document.querySelector("track")?.src).toBe("blob:subtitles"));
    expect(document.querySelector("track")?.track.mode).toBe("showing");
    expect(audio().paused).toBe(true);
  });

  it("gives Space to the video while one is open, never to the music, and Escape closes it", async () => {
    vi.stubGlobal(
      "URL",
      Object.assign(URL, { createObjectURL: () => "blob:subtitles", revokeObjectURL: () => undefined }),
    );
    await at("/albums/1");
    await keys("{Enter}");
    await playing(1);
    await keys("{Control>}5{/Control}");
    await userEvent.click(await screen.findByRole("link", { name: /A Test Pattern/ }));
    await vi.waitFor(() => expect(document.querySelector("video")).toBeTruthy());
    const play = vi.mocked(HTMLMediaElement.prototype.play);
    play.mockClear();
    await keys(" ");
    expect(play.mock.contexts).toEqual([document.querySelector("video")]);
    await keys("{Control>}{ArrowRight}{/Control}");
    expect(play.mock.contexts).not.toContain(audio());
    await keys("{Escape}");
    expect(await screen.findByRole("heading", { name: "Videos", level: 1 })).toBeTruthy();
    expect(document.querySelector("video")).toBeNull();
  });
});
