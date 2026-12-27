import { expect, it } from "vitest";
import { releaseConfig } from "../../scripts/release-config";

const cargo = '[workspace.package]\nedition = "2024"\nversion = "0.3.0"\n';

it("numbers a release after the run that builds it, within the version in Cargo.toml", () => {
  expect(releaseConfig(cargo, "58").version).toBe("0.3.58");
});

it("asks for files that installed copies can update from", () => {
  expect(releaseConfig(cargo, "58").bundle.createUpdaterArtifacts).toBe(true);
});

it("refuses to go on without a number", () => {
  expect(() => releaseConfig(cargo, "")).toThrow("number");
});
