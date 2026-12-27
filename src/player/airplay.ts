import { useEffect, useMemo, useState, type RefObject } from "react";

// What WebKit on a Mac adds to an <audio> or a <video>.
interface WirelessMedia extends HTMLMediaElement {
  webkitShowPlaybackTargetPicker?(): void;
  readonly webkitCurrentPlaybackTargetIsWireless?: boolean;
}

export interface AirPlay {
  // Whether there is a speaker or a screen to play to.
  offered: boolean;
  // Whether it plays there now.
  on: boolean;
  // Opens the system's own list. Only a click or a key may, so nothing is awaited before it.
  choose(): void;
}

// Milliseconds. WebKit says there is nothing each time a song loads, and looks again.
const GONE_FOR_GOOD = 10_000;

export function useAirPlay(element: RefObject<HTMLMediaElement | null>): AirPlay {
  const [offered, setOffered] = useState(false);
  const [on, setOn] = useState(false);

  useEffect(() => {
    const media = element.current as WirelessMedia | null;
    if (!media?.webkitShowPlaybackTargetPicker) return;
    let going: ReturnType<typeof setTimeout> | undefined;
    const onAvailability = (event: Event) => {
      clearTimeout(going);
      if ((event as Event & { availability: string }).availability === "available") setOffered(true);
      else going = setTimeout(() => setOffered(false), GONE_FOR_GOOD);
    };
    const onTarget = () => setOn(media.webkitCurrentPlaybackTargetIsWireless ?? false);
    // WebKit looks for speakers only while somebody listens for them.
    media.addEventListener("webkitplaybacktargetavailabilitychanged", onAvailability);
    media.addEventListener("webkitcurrentplaybacktargetiswirelesschanged", onTarget);
    return () => {
      clearTimeout(going);
      media.removeEventListener("webkitplaybacktargetavailabilitychanged", onAvailability);
      media.removeEventListener("webkitcurrentplaybacktargetiswirelesschanged", onTarget);
    };
  }, [element]);

  return useMemo(
    () => ({
      offered: offered || on,
      on,
      choose: () => (element.current as WirelessMedia | null)?.webkitShowPlaybackTargetPicker?.(),
    }),
    [element, offered, on],
  );
}
