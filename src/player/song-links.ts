type LinkFor = (id: number) => Promise<string>;

// What comes from this computer is one run of bytes: the sound, its type, and the type's length.
function soundIn(parcel: ArrayBuffer): Blob {
  const bytes = new Uint8Array(parcel);
  const end = bytes.length - 1 - (bytes.at(-1) ?? 0);
  return new Blob([bytes.subarray(0, end)], { type: new TextDecoder().decode(bytes.subarray(end, -1)) });
}

// Where a song plays from: this computer when it was downloaded, and the server otherwise. One player
// asks, for one song at a time, so the last song's bytes are let go when the next is there.
export function songLinks(kept: (id: number) => Promise<ArrayBuffer>, stream: LinkFor): LinkFor {
  let last: string | null = null;
  let asked = 0;
  const now = (link: string | null) => {
    if (last) URL.revokeObjectURL(last);
    last = link;
  };
  return async (id) => {
    const turn = ++asked;
    const parcel = await kept(id).catch(() => null);
    if (parcel === null) {
      const link = await stream(id);
      if (turn === asked) now(null);
      return link;
    }
    // Another song was asked for meanwhile, and nobody waits for this one.
    if (turn !== asked) return "";
    const link = URL.createObjectURL(soundIn(parcel));
    now(link);
    return link;
  };
}
