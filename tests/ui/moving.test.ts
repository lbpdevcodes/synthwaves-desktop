import { describe, expect, it } from "vitest";
import { movedTo, placeAfterStep } from "../../src/lists/moving";

const letters = (order: number[]) => order.map((row) => "abcde"[row]).join("");
const rows = (...some: number[]) => new Set(some);

describe("moving rows", () => {
  it("puts them before the place dropped at, in their own order", () => {
    expect(letters(movedTo(5, rows(0), 3))).toBe("bcade");
    expect(letters(movedTo(5, rows(3), 0))).toBe("dabce");
    expect(letters(movedTo(5, rows(1), 5))).toBe("acdeb");
    expect(letters(movedTo(5, rows(4, 0), 2))).toBe("baecd");
  });
  it("changes nothing when dropped where they are", () => {
    expect(letters(movedTo(5, rows(1, 2), 1))).toBe("abcde");
    expect(letters(movedTo(5, rows(1, 2), 3))).toBe("abcde");
  });
  it("steps one place up or down, and stops at the ends", () => {
    const step = (some: Set<number>, by: 1 | -1) => letters(movedTo(5, some, placeAfterStep(5, some, by)));
    expect(step(rows(2), -1)).toBe("acbde");
    expect(step(rows(2), 1)).toBe("abdce");
    expect(step(rows(1, 2), 1)).toBe("adbce");
    expect(step(rows(0), -1)).toBe("abcde");
    expect(step(rows(4), 1)).toBe("abcde");
  });
});
