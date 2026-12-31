import { useCallback, useSyncExternalStore } from "react";

function useMedia(query: string): boolean {
  const hear = useCallback(
    (changed: () => void) => {
      const media = window.matchMedia?.(query);
      media?.addEventListener("change", changed);
      return () => media?.removeEventListener("change", changed);
    },
    [query],
  );
  return useSyncExternalStore(hear, () => window.matchMedia?.(query).matches ?? false);
}

// Worked by a finger: nothing can rest on a thing before it is pressed. styles.css asks the same.
export const useTouch = () => useMedia("(hover: none)");

// A phone held upright.
export const useUpright = () => useMedia("(width < 700px)");

// As small as a phone, whichever way it is held. A computer's window never is.
export const useCompact = () => useMedia("(width < 700px), (height < 500px)");
