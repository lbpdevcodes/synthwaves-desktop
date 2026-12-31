import { useState } from "react";
import { IconButton } from "../components/buttons";
import { CloseIcon } from "../components/icons";
import { Note } from "../components/page";
import { SongTable } from "../components/song-table";
import { usePlayer } from "../player/player";
import { counted } from "../words";
import { ScrollerProvider } from "./scroller";

export function QueuePanel({ onClose }: { onClose(): void }) {
  const { queue, jump } = usePlayer();
  const [scroller, setScroller] = useState<HTMLElement | null>(null);
  const left = queue ? queue.tracks.length - queue.index - 1 : 0;
  return (
    <aside aria-label="Queue" className="queue-panel">
      <header data-tauri-drag-region className="bar-top flex shrink-0 items-center justify-between pr-2 pl-4">
        <h2 className="font-display text-xl font-semibold">Queue</h2>
        <span className="mr-auto pl-2 text-[13px] text-muted">{queue && `${counted(left, "song")} left`}</span>
        <IconButton label="Close queue" action="queue" tip="below" onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </header>
      <div ref={setScroller} className="min-h-0 flex-1 overflow-y-auto px-4 pb-3">
        <ScrollerProvider value={scroller}>
          {queue ? (
            <SongTable
              label="Queue"
              songs={queue.tracks}
              narrow
              chosenFirst={queue.index}
              current={queue.index}
              onPlay={jump}
              main={false}
            />
          ) : (
            <div>
              <Note>Play something, and what comes next shows up here.</Note>
            </div>
          )}
        </ScrollerProvider>
      </div>
    </aside>
  );
}
