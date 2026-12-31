import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

// iOS opens the window it knew the Swift app by, and finds its class by this name. Without it, the
// screen stays black for everybody who updates.
it("names its window as the Swift app did", () => {
  const plist = readFileSync("src-tauri/Info.ios.plist", "utf8").replace(/\s+/g, "");
  expect(plist).toContain(
    "<key>UISceneConfigurationName</key><string>DefaultConfiguration</string>" +
      "<key>UISceneDelegateClassName</key><string>TaoSceneDelegate</string>",
  );
});
