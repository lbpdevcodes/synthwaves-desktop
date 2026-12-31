import { useQueryClient, type FetchQueryOptions, type QueryKey } from "@tanstack/react-query";
import { useDownloads } from "../downloads";
import { useOverThePage } from "../editing/over-the-page";
import type { ListedTrack } from "../player/queue";
import { counted, THIS_DEVICE } from "../words";
import { TextButton } from "./buttons";
import { DownloadIcon } from "./icons";
import type { MenuItem } from "./menu";

const WORDS = { here: "Downloaded", coming: "Downloading…", "not here": "Download" };

// Keeps every song of an album or a playlist on this computer.
export function DownloadButton({ songs }: { songs: ListedTrack[] }) {
  const { standing, add } = useDownloads();
  const now = standing(songs);
  return (
    <TextButton disabled={now !== "not here" || !songs.some((song) => song.has_audio)} onClick={() => void add(songs)}>
      <DownloadIcon className="size-4" /> <span className="touch:sr-only">{WORDS[now]}</span>
    </TextButton>
  );
}

// Beside the name of a song that is on this computer, or on its way.
export function DownloadMark({ id }: { id: number }) {
  const { isKept, isComing } = useDownloads();
  const words = isKept(id) ? "Downloaded" : isComing(id) ? "Downloading" : null;
  if (!words) return null;
  return (
    <span
      role="img"
      aria-label={words}
      title={words}
      className={`shrink-0 ${isKept(id) ? "text-primary-strong" : "text-faint"}`}
    >
      <DownloadIcon className="size-3.5" />
    </span>
  );
}

// The menu's line for an album or a playlist, whose songs may have to be read first.
export function useDownloadItem() {
  const client = useQueryClient();
  const downloads = useDownloads();
  const { tell, tellTrouble } = useOverThePage();

  return <T, K extends QueryKey>(
    question: FetchQueryOptions<T, Error, T, K>,
    songsOf: (answer: T) => ListedTrack[],
  ): MenuItem => {
    const known = client.getQueryData<T>(question.queryKey);
    const songs = known === undefined ? [] : songsOf(known);
    if (downloads.standing(songs) !== "not here")
      return { name: "Remove downloads", onPick: () => void downloads.remove(songs.map(({ id }) => id)) };
    const download = async () => {
      const all = songsOf(await client.fetchQuery(question));
      const count = downloads.missing(all).length;
      if (count) await downloads.add(all);
      tell(count ? `Downloading ${counted(count, "song")}.` : `Its songs are on ${THIS_DEVICE} already.`);
    };
    return { name: "Download", onPick: () => void download().catch(tellTrouble) };
  };
}
