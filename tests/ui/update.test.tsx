import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fakeServer } from "../../scenes/fake";
import { App } from "../../src/app";
import { ServerProvider } from "../../src/lib/context";
import type { Server } from "../../src/lib/server";

const open = async (different: Partial<Server>) => {
  render(
    <ServerProvider value={fakeServer(different)}>
      <App />
    </ServerProvider>,
  );
  await screen.findByRole("navigation", { name: "Library" });
};
const offer = () => screen.findByRole("button", { name: /Restart to update/ });

beforeEach(() => {
  localStorage.clear();
  window.location.hash = "";
});
afterEach(cleanup);

it("offers to restart once a newer version is here", async () => {
  await open({ update: async () => "0.1.58" });
  expect((await offer()).textContent).toContain("0.1.58");
});

it("offers nothing when this is the newest version", async () => {
  const update = vi.fn(async () => null);
  await open({ update });
  await vi.waitFor(() => expect(update).toHaveBeenCalledOnce());
  expect(screen.queryByRole("button", { name: /Restart to update/ })).toBeNull();
});

it("restarts into the new version when asked", async () => {
  const restartToUpdate = vi.fn(async () => undefined);
  await open({ update: async () => "0.1.58", restartToUpdate });
  await userEvent.click(await offer());
  expect(restartToUpdate).toHaveBeenCalledOnce();
});

it("says so when the update can't be installed, and can be asked again", async () => {
  await open({ update: async () => "0.1.58", restartToUpdate: () => Promise.reject({ kind: "update_failed" }) });
  await userEvent.click(await offer());
  expect((await screen.findByRole("alert")).textContent).toContain("update couldn't be installed");
  expect(((await offer()) as HTMLButtonElement).disabled).toBe(false);
});

it("keeps quiet when it can't look for updates", async () => {
  const update = vi.fn(() => Promise.reject({ kind: "update_failed" }));
  await open({ update });
  await vi.waitFor(() => expect(update).toHaveBeenCalledOnce());
  expect(screen.queryByRole("alert")).toBeNull();
});

it("offers it to somebody who can't sign in, since it may be what mends that", async () => {
  render(
    <ServerProvider value={fakeServer({ signedIn: async () => false, update: async () => "0.1.58" })}>
      <App />
    </ServerProvider>,
  );
  await screen.findByLabelText("Password");
  expect(await offer()).toBeTruthy();
});
