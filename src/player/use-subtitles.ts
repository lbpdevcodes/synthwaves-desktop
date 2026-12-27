import { useEffect, useState } from "react";
import { useServer } from "../lib/context";
import { useKept } from "../lib/preference";
import type { Subtitle, Video } from "../library";

const OFF = "";
const isLabel = (value: unknown): value is string => typeof value === "string";

// The subtitles shown. A language, or none, is kept for the next video. Nobody having said, the first
// are shown.
export function useSubtitles({ id, subtitles }: Video) {
  const server = useServer();
  const [label, keepLabel] = useKept<string | null>("subtitles", null, isLabel);
  const [chosen, setChosen] = useState<Subtitle | null>(() => {
    if (label === null) return subtitles[0] ?? null;
    return subtitles.find((one) => one.label === label) ?? null;
  });
  // A blob address: the page can't give a <track> the session.
  const [text, setText] = useState<{ of: number; address: string } | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    setMissing(false);
    if (!chosen) return;
    let wanted = true;
    let made: string | null = null;
    server.subtitles(id, chosen.id).then(
      (vtt) => {
        if (!wanted) return;
        made = URL.createObjectURL(new Blob([vtt], { type: "text/vtt" }));
        setText({ of: chosen.id, address: made });
      },
      () => wanted && setMissing(true),
    );
    return () => {
      wanted = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [server, id, chosen]);

  const choose = (next: Subtitle | null) => {
    keepLabel(next?.label ?? OFF);
    setChosen(next);
  };
  return {
    chosen,
    choose,
    missing,
    toggle: () => choose(chosen ? null : (subtitles[0] ?? null)),
    address: chosen && text?.of === chosen.id ? text.address : null,
  };
}
