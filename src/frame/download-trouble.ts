import { useEffect, useRef } from "react";
import { useMatch } from "react-router";
import { useDownloads } from "../downloads";
import { useOverThePage } from "../editing/over-the-page";
import { counted } from "../words";

// Says so, wherever somebody is, when songs didn't come. Once they are through, not at each one.
export function useDownloadTrouble() {
  const { going, failed } = useDownloads();
  const { tell } = useOverThePage();
  // Its own page says it already.
  const there = useMatch("/downloads") !== null;
  const known = useRef(0);
  const count = failed.length;
  useEffect(() => {
    if (going) return void (known.current = Math.min(known.current, count));
    if (count > known.current && !there) tell(`${counted(count, "song")} couldn't be downloaded. See Downloads.`, true);
    known.current = count;
  }, [going, count, there, tell]);
}
