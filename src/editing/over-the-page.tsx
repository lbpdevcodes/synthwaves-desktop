import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation } from "react-router";
import { wordsFor } from "../lib/trouble";

type Shown = (leave: () => void) => ReactNode;

interface OverThePage {
  // Opens a dialog, which is given what closes it.
  open(shown: Shown): void;
  leave(): void;
  // Says that something was done, for a while, or in other words than an error's that it wasn't.
  tell(words: string, trouble?: boolean): void;
  // Says why something wasn't.
  tellTrouble(error: unknown): void;
}

const Context = createContext<OverThePage | null>(null);

export function useOverThePage(): OverThePage {
  const over = useContext(Context);
  if (!over) throw new Error("useOverThePage needs an OverThePageProvider");
  return over;
}

const READING = 5000;
const READING_TROUBLE = 12_000;

// What lies over the page: one dialog at a time, and the word that says how an edit went.
export function OverThePageProvider({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState<Shown | null>(null);
  const [said, setSaid] = useState<{ words: string; trouble: boolean } | null>(null);
  const before = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!said) return;
    const timer = setTimeout(() => setSaid(null), said.trouble ? READING_TROUBLE : READING);
    return () => clearTimeout(timer);
  }, [said]);

  const over = useMemo<OverThePage>(() => {
    const leave = () => {
      setShown(null);
      before.current?.focus({ preventScroll: true });
      before.current = null;
    };
    return {
      open: (next) => {
        // One dialog can lead to another, and the focus goes back to where the first began.
        before.current ??= document.activeElement as HTMLElement | null;
        setShown(() => next);
      },
      leave,
      tell: (words, trouble = false) => setSaid({ words, trouble }),
      tellTrouble: (error) => setSaid({ words: wordsFor(error), trouble: true }),
    };
  }, []);

  // Going anywhere leaves the question behind, and the page gone to has the focus.
  const { key } = useLocation();
  useEffect(() => {
    before.current = null;
    setShown(null);
  }, [key]);

  return (
    <Context value={over}>
      {children}
      {shown?.(over.leave)}
      {said && (
        <p role={said.trouble ? "alert" : "status"} className="said">
          {said.words}
        </p>
      )}
    </Context>
  );
}
