// node scripts/write-latest.ts <version> <folder>: writes latest.json into the folder, from the .sig files there.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { latest } from "./latest.ts";

const [version, folder] = process.argv.slice(2);
if (!version || !folder) throw new Error("Usage: node scripts/write-latest.ts <version> <folder>");

const signed = readdirSync(folder).filter((name) => name.endsWith(".sig"));
const signatures = Object.fromEntries(
  signed.map((name) => [name.slice(0, -".sig".length), readFileSync(join(folder, name), "utf8").trim()]),
);
writeFileSync(join(folder, "latest.json"), `${JSON.stringify(latest(version, signatures), null, 2)}\n`);
