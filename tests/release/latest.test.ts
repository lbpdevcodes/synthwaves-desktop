import { expect, it } from "vitest";
import { latest } from "../../scripts/latest";

const FILES = {
  "synthwaves.fm.app.tar.gz": "mac",
  "synthwaves.fm_0.1.58_x64-setup.exe": "windows",
  "synthwaves.fm_0.1.58_amd64.AppImage": "linux",
};

it("points each system at its own file of this release, with that file's signature", () => {
  const at = "https://github.com/lbpdevcodes/synthwaves-desktop/releases/download/v0.1.58";
  const mac = { url: `${at}/synthwaves.fm.app.tar.gz`, signature: "mac" };
  expect(latest("0.1.58", FILES)).toEqual({
    version: "0.1.58",
    platforms: {
      "darwin-aarch64": mac,
      "darwin-x86_64": mac,
      "windows-x86_64-nsis": { url: `${at}/synthwaves.fm_0.1.58_x64-setup.exe`, signature: "windows" },
      "linux-x86_64-appimage": { url: `${at}/synthwaves.fm_0.1.58_amd64.AppImage`, signature: "linux" },
    },
  });
});

it("refuses a release that lacks one system's file", () => {
  const withoutMac = Object.fromEntries(Object.entries(FILES).slice(1));
  expect(() => latest("0.1.58", withoutMac)).toThrow(".app.tar.gz");
});

it("refuses a release with two files for one system", () => {
  expect(() => latest("0.1.58", { ...FILES, "old_x64-setup.exe": "windows" })).toThrow("-setup.exe");
});
