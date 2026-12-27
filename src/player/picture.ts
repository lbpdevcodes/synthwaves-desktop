import { useEffect, useState, type RefObject } from "react";

export interface Picture {
  // Whether this web view can float a video.
  offered: boolean;
  floating: boolean;
  // Only a click or a key may float it, so nothing is awaited before it.
  float(): void;
  land(): void;
}

// A video floating over other apps. Its window has buttons of its own, so what it is doing is heard from
// the video, never taken from what was asked.
export function usePicture(element: RefObject<HTMLVideoElement | null>): Picture {
  const [floating, setFloating] = useState(false);
  const offered = document.pictureInPictureEnabled ?? false;

  const land = () => {
    // One that is just closing has nothing left to give back.
    if (document.pictureInPictureElement) void document.exitPictureInPicture().catch(() => undefined);
  };
  useEffect(() => {
    const video = element.current!;
    const onFloat = () => setFloating(true);
    const onLand = () => setFloating(false);
    video.addEventListener("enterpictureinpicture", onFloat);
    video.addEventListener("leavepictureinpicture", onLand);
    return () => {
      video.removeEventListener("enterpictureinpicture", onFloat);
      video.removeEventListener("leavepictureinpicture", onLand);
      if (document.pictureInPictureElement === video) land();
    };
  }, [element]);

  return {
    offered,
    floating,
    // Refused only before the video has opened, when there is no picture yet.
    float: () => void (offered && element.current?.requestPictureInPicture().catch(() => undefined)),
    land,
  };
}
