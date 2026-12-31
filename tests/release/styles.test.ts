// @vitest-environment node
import { build } from "vite";
import { beforeAll, expect, it } from "vitest";

// The dev server doesn't minify, so only a build shows what the minifier drops.
let css = "";

beforeAll(async () => {
  const built = await build({ logLevel: "silent", build: { write: false } });
  if (!("output" in built)) throw new Error("Expected one build");
  css = built.output
    .flatMap((file) => (file.type === "asset" && file.fileName.endsWith(".css") ? [String(file.source)] : []))
    .join("");
}, 60_000);

it("keeps clear of a phone's notch and home bar", () => {
  expect(css).toMatch(/--safe-top:\s*env\(safe-area-inset-top/);
  expect(css).toMatch(/--safe-bottom:\s*env\(safe-area-inset-bottom/);
});

it("says where the page ends on a computer", () => {
  expect(css).toMatch(/--foot:\s*5\.75rem/);
});

it("is laid out for a phone held sideways too", () => {
  expect(css).toMatch(/@media[^{]*(height\s*<\s*500px|min-height:\s*500px)/);
});
