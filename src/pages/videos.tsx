import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useSearchParams } from "react-router";
import { TextButton } from "../components/buttons";
import { Choice } from "../components/choice";
import { ListTitle } from "../components/list-title";
import { Loaded, Note, Shelf } from "../components/page";
import { Pager } from "../components/pager";
import { FolderTiles, VideoTiles } from "../components/tiles";
import { useKept } from "../lib/preference";
import { useLibrary, type Videos } from "../library";
import {
  foldersFor,
  genresOf,
  KINDS,
  moviesFor,
  narrows,
  ORDERS,
  pageOf,
  WATCHED,
  type Order,
  type Wanted,
} from "../lists/videos";
import { useView, type View } from "../lists/view";

const KIND_NAMES = { any: "All", show: "Shows", movie: "Movies", collection: "Collections" };
const FOLDERS_NAMED = { any: "Shows and collections", show: "Shows", movie: "", collection: "Collections" };
const WATCHED_NAMES = { any: "Any", no: "Not watched", yes: "Watched" };
const ORDER_NAMES = { added: "Date added", title: "Title", year: "Year" };

const isOrder = (value: unknown): value is Order => ORDERS.some((order) => order === value);
const oneOf = <T extends string>(all: readonly T[], value: string | null): T =>
  all.find((one) => one === value) ?? all[0]!;
// The server files "science fiction".
const titled = (genre: string) => genre.replace(/(^|[\s/-])\p{L}/gu, (start) => start.toUpperCase());

export function VideosPage() {
  const videos = useQuery(useLibrary().videos);
  const [view, setView] = useView();
  return (
    <>
      <ListTitle title="Videos" view={view} onView={setView} />
      <Loaded query={videos} what="your videos">
        {(all) =>
          all.folders.length + all.movies.length === 0 ? (
            <Note>No videos yet. They are added with the server's own import_video command.</Note>
          ) : (
            <Library videos={all} view={view} />
          )
        }
      </Loaded>
    </>
  );
}

// What is wanted and which page are in the address, so Back finds them.
function useWanted() {
  const [asked, ask] = useSearchParams();
  const wanted: Wanted = {
    kind: oneOf(KINDS, asked.get("kind")),
    genre: asked.get("genre"),
    watched: oneOf(WATCHED, asked.get("watched")),
  };
  // From the first page again, and no step for Back.
  const restart = (change: (now: URLSearchParams) => void) =>
    ask(
      (now) => {
        change(now);
        now.delete("page");
        return now;
      },
      { replace: true },
    );
  const set = (name: keyof Wanted, value: string | null) =>
    restart((now) => (value === null || value === "any" ? now.delete(name) : now.set(name, value)));
  const turn = (page: number) =>
    ask((now) => {
      now.set("page", String(page));
      return now;
    });
  return {
    wanted,
    page: Number(asked.get("page") ?? 1),
    set,
    clear: () => ask({}, { replace: true }),
    firstPage: () => restart(() => undefined),
    turn,
  };
}

function Library({ videos: { continuing, folders, movies }, view }: { videos: Videos; view: View }) {
  const { wanted, page: asked, set, clear, firstPage, turn } = useWanted();
  const [kept, keepOrder] = useKept<Order>("videos-order", "added", isOrder);
  // An older server says neither genres nor dates.
  const dated = movies.some(({ added_at }) => added_at);
  const order = kept === "added" && !dated ? "title" : kept;
  const genres = genresOf(folders, movies);

  const { items, ...paged } = pageOf(moviesFor(movies, wanted, order), asked);
  // The shelves above the movies belong to their first page.
  const first = paged.page === 1;
  const shownFolders = first ? foldersFor(folders, wanted) : [];

  // Turning the page takes away the button that was pressed, and the new page is read from its top.
  const title = useRef<HTMLHeadingElement>(null);
  const before = useRef(paged.page);
  useEffect(() => {
    if (before.current !== paged.page) title.current?.focus({ preventScroll: true });
    before.current = paged.page;
  }, [paged.page]);
  const sortBy = (next: Order) => {
    keepOrder(next);
    if (!first) firstPage();
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 pb-5">
        <div role="radiogroup" aria-label="Kind" className="mr-2 flex gap-1">
          {KINDS.map((kind) => (
            <label key={kind} className="season">
              <input
                type="radio"
                name="kind"
                className="sr-only"
                checked={kind === wanted.kind}
                onChange={() => set("kind", kind)}
              />
              {KIND_NAMES[kind]}
            </label>
          ))}
        </div>
        {genres.length > 0 && (
          <Choice
            label="Genre"
            chosen={wanted.genre}
            options={[{ value: null, name: "Any" }, ...genres.map((genre) => ({ value: genre, name: titled(genre) }))]}
            onChoose={(genre) => set("genre", genre)}
          />
        )}
        <Choice
          label="Watched"
          chosen={wanted.watched}
          options={WATCHED.map((value) => ({ value, name: WATCHED_NAMES[value] }))}
          onChoose={(watched) => set("watched", watched)}
        />
        {narrows(wanted) && <TextButton onClick={clear}>Clear filters</TextButton>}
      </div>
      {continuing.length > 0 && first && !narrows(wanted) && (
        <Shelf title="Continue watching">
          <VideoTiles items={continuing} rows={1} />
        </Shelf>
      )}
      {shownFolders.length > 0 && (
        <Shelf title={FOLDERS_NAMED[wanted.kind]}>
          <FolderTiles items={shownFolders} view={view} />
        </Shelf>
      )}
      {items.length > 0 && (
        <>
          <section className="pb-5">
            <div className="flex items-center justify-between pb-3">
              <h2 ref={title} tabIndex={-1} className="font-display text-xl font-semibold outline-none">
                Movies
              </h2>
              <Choice
                label="Sort"
                chosen={order}
                options={ORDERS.filter((one) => one !== "added" || dated).map((value) => ({
                  value,
                  name: ORDER_NAMES[value],
                }))}
                onChoose={sortBy}
              />
            </div>
            <VideoTiles key={paged.page} items={items} view={view} />
          </section>
          <Pager {...paged} onTurn={turn} />
        </>
      )}
      {shownFolders.length + items.length === 0 && <Note>No videos match these filters.</Note>}
    </>
  );
}
