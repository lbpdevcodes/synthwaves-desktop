// What installed copies read to find a newer version: latest.json, beside the files of a release.
const RELEASES = "https://github.com/lbpdevcodes/synthwaves-desktop/releases/download";

// Which file each system updates from, by the end of its name. The one for a Mac runs on both kinds. A .deb
// or .rpm is left out, so those copies are updated by hand.
const FILES = {
  "darwin-aarch64": ".app.tar.gz",
  "darwin-x86_64": ".app.tar.gz",
  "windows-x86_64-nsis": "-setup.exe",
  "linux-x86_64-appimage": ".AppImage",
};

// `signatures` is each file's signature by the file's name.
export function latest(version: string, signatures: Record<string, string>) {
  const fileFor = (end: string) => {
    const names = Object.keys(signatures).filter((name) => name.endsWith(end));
    if (names.length !== 1) throw new Error(`Expected one signed file ending in ${end}, found ${names.length}`);
    return { url: `${RELEASES}/v${version}/${names[0]}`, signature: signatures[names[0]!]! };
  };
  const platforms = Object.fromEntries(Object.entries(FILES).map(([system, end]) => [system, fileFor(end)]));
  return { version, platforms };
}
