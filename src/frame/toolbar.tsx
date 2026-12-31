import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useLocation, useNavigate, useNavigationType, useSearchParams } from "react-router";
import { IconButton } from "../components/buttons";
import { BackIcon, ForwardIcon, SearchIcon } from "../components/icons";
import { hasCommandKey } from "../lib/platform";
import { useCompact } from "../lib/window";
import { keysFor } from "../lib/shortcuts";
import { pageNumber } from "./places";

// How long the typing rests before the server is asked.
const REST = 150;

// Whether there is a page behind this one, or ahead of it.
function useWhereabouts() {
  const location = useLocation();
  const type = useNavigationType();
  const last = useRef(0);
  const at = pageNumber();
  const [ways, setWays] = useState({ back: at > 0, forward: false });
  useEffect(() => {
    // Opening a new page drops whatever was ahead.
    last.current = type === "PUSH" ? at : Math.max(last.current, at);
    setWays({ back: at > 0, forward: at < last.current });
  }, [location, type, at]);
  return ways;
}

export function Toolbar({ search }: { search: RefObject<HTMLInputElement | null> }) {
  const navigate = useNavigate();
  const compact = useCompact();
  const { back, forward } = useWhereabouts();
  return (
    <header data-tauri-drag-region className="bar-top flex shrink-0 items-center gap-1 px-4 compact:px-2">
      <IconButton label="Back" action="back" tip="below" disabled={!back} onClick={() => void navigate(-1)}>
        <BackIcon />
      </IconButton>
      {!compact && (
        <IconButton label="Forward" action="forward" tip="below" disabled={!forward} onClick={() => void navigate(1)}>
          <ForwardIcon />
        </IconButton>
      )}
      <SearchField field={search} />
    </header>
  );
}

function SearchField({ field }: { field: RefObject<HTMLInputElement | null> }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const searching = pathname === "/search";
  const asked = useSearchParams()[0].get("q") ?? "";
  const [words, setWords] = useState(searching ? asked : "");
  const waiting = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Going to another page leaves the field, so that the page's own list can take the arrows. Clearing the
  // words goes back a page too, but there somebody is about to type others.
  const cleared = useRef(false);
  useLayoutEffect(() => {
    if (!searching && !cleared.current) field.current?.blur();
    cleared.current = false;
  }, [pathname, searching, field]);

  // Leaving the results clears the field, and Back to them fills it again.
  useEffect(() => {
    if (document.activeElement !== field.current || !searching) setWords(searching ? asked : "");
  }, [searching, asked, field]);

  // Going somewhere else, or signing out, calls off a search that was about to start.
  useEffect(() => {
    if (!searching) clearTimeout(waiting.current);
    return () => clearTimeout(waiting.current);
  }, [pathname, searching]);

  const type = (next: string) => {
    setWords(next);
    clearTimeout(waiting.current);
    waiting.current = setTimeout(() => {
      const q = next.trim();
      // One entry in the history for a search, however many letters it took.
      if (q) void navigate(`/search?q=${encodeURIComponent(q)}`, { replace: searching });
      else if (searching) {
        cleared.current = true;
        void navigate(-1);
      }
    }, REST);
  };

  return (
    <label className="search-field">
      <SearchIcon className="size-4 text-muted" />
      <input
        ref={field}
        type="search"
        aria-label="Search your library"
        placeholder="Search your library"
        value={words}
        onChange={(event) => type(event.target.value)}
        onKeyDown={(event) => event.key === "Escape" && event.currentTarget.blur()}
        spellCheck={false}
        autoComplete="off"
      />
      <kbd className="text-xs text-faint">{keysFor("search", hasCommandKey)}</kbd>
    </label>
  );
}
