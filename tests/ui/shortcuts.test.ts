import { describe, expect, it } from "vitest";
import { actionFor, keysFor, type Press } from "../../src/lib/shortcuts";

const press = (key: string, held: Partial<Press> = {}): Press => ({
  key,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...held,
});
const cmd = { metaKey: true };
const ctrl = { ctrlKey: true };

describe("the keys", () => {
  it("play and pause with Space, but never while typing or on a control that Space presses", () => {
    expect(actionFor(press(" "), "page", true)).toBe("toggle");
    expect(actionFor(press(" "), "field", true)).toBeNull();
    expect(actionFor(press(" "), "control", true)).toBeNull();
  });

  it("use Command on a Mac and Control elsewhere, and never the other", () => {
    expect(actionFor(press("ArrowRight", cmd), "page", true)).toBe("next");
    expect(actionFor(press("ArrowRight", ctrl), "page", false)).toBe("next");
    expect(actionFor(press("ArrowRight", ctrl), "page", true)).toBeNull();
    expect(actionFor(press("ArrowRight", cmd), "page", false)).toBeNull();
  });

  it("leave the arrows alone while typing, where they move the cursor", () => {
    for (const key of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"])
      expect(actionFor(press(key, cmd), "field", true)).toBeNull();
  });

  it("go to a section or to search from anywhere, a field included", () => {
    expect(actionFor(press("3", cmd), "field", true)).toBe("artists");
    expect(actionFor(press("f", cmd), "field", true)).toBe("search");
    expect(actionFor(press("[", cmd), "page", true)).toBe("back");
  });

  it("do nothing with another key held, which means something else", () => {
    expect(actionFor(press("ArrowRight", { ...cmd, shiftKey: true }), "page", true)).toBeNull();
    expect(actionFor(press("f", { ...cmd, altKey: true }), "page", true)).toBeNull();
    expect(actionFor(press("f"), "page", true)).toBeNull();
  });

  it("are written as each system writes them", () => {
    expect(keysFor("next", true)).toBe("⌘→");
    expect(keysFor("next", false)).toBe("Ctrl+→");
    expect(keysFor("toggle", true)).toBe("Space");
  });
});
