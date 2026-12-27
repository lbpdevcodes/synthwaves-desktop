import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useServer } from "../lib/context";

interface FullScreen {
  full: boolean;
  toggle(): Promise<void>;
  // Whether there was anything to give back.
  leave(): Promise<boolean>;
}

const Context = createContext<FullScreen | null>(null);

export function useFullScreen(): FullScreen {
  const screen = useContext(Context);
  if (!screen) throw new Error("useFullScreen needs a FullScreenProvider");
  return screen;
}

// The whole screen for a video, and for the episode after it. What a video took is given back when the
// last one closes: a window that filled the screen before stays so.
export function FullScreenProvider({ watching, children }: { watching: boolean; children: ReactNode }) {
  const server = useServer();
  const [full, setFull] = useState(false);
  const taken = useRef(false);

  const set = async (on: boolean) => {
    taken.current = on;
    setFull(on);
    await server.setFullScreen(on);
  };
  useEffect(() => {
    if (!watching) return;
    void server.isFullScreen().then(setFull);
    return () => {
      if (taken.current) void server.setFullScreen(false);
      taken.current = false;
    };
  }, [server, watching]);

  const toggle = async () => set(!(await server.isFullScreen()));
  const leave = async () => {
    if (!taken.current || !(await server.isFullScreen())) return false;
    await set(false);
    return true;
  };
  return <Context value={{ full, toggle, leave }}>{children}</Context>;
}
