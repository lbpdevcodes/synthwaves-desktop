// node scripts/release-config.ts <number>: prints what a release's build has beyond tauri.conf.json.
import { readFileSync } from "node:fs";

export function releaseConfig(cargo: string, number: string) {
  if (!/^\d+$/.test(number)) throw new Error("A release needs the number of the run that builds it");
  const series = /^version = "(\d+\.\d+)\.\d+"$/m.exec(cargo)?.[1];
  if (!series) throw new Error("Cargo.toml has no version");
  return { version: `${series}.${number}`, bundle: { createUpdaterArtifacts: true } };
}

if (import.meta.main) {
  console.log(JSON.stringify(releaseConfig(readFileSync("Cargo.toml", "utf8"), process.argv[2] ?? "")));
}
