import { QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { createHashRouter, RouterProvider } from "react-router";
import { DownloadsProvider } from "./downloads";
import { Frame } from "./frame/frame";
import { Places, PlacesProvider } from "./frame/places";
import { ServerProvider, useServer } from "./lib/context";
import type { Server } from "./lib/server";
import { isOffline, isSignedOut, wordsFor } from "./lib/trouble";
import { AlbumPage, ArtistPage, PlaylistPage } from "./pages/details";
import { DownloadsPage } from "./pages/downloads";
import { LibraryPage } from "./pages/library";
import { AlbumsPage, ArtistsPage, HomePage, PlaylistsPage } from "./pages/lists";
import { SearchPage } from "./pages/search";
import { ShowPage } from "./pages/show";
import { VideoPage } from "./pages/video";
import { VideosPage } from "./pages/videos";
import { FilmProvider, type FilmControls } from "./player/film-controls";
import { PlayerProvider, usePlayer } from "./player/player";
import { forgetQueue } from "./player/queue";

const NOT_TOLD = "Signed out here, but your server couldn't be told. Change your password if that matters.";

type Leave = (note?: string) => void;

// The library changes through other apps too, so a page shows what it has at once and reads again behind
// it after five minutes. Keeping an hour's pages makes Back instant.
const newClient = (leave: Leave) =>
  new QueryClient({
    queryCache: new QueryCache({ onError: (error) => isSignedOut(error) && leave(wordsFor(error)) }),
    defaultOptions: {
      queries: {
        // The app's own word on being offline, not the web view's guess.
        networkMode: "always",
        retry: false,
        staleTime: 5 * 60_000,
        gcTime: 60 * 60_000,
      },
    },
  });

const newRouter = (onSignOut: () => void) =>
  createHashRouter([
    {
      element: <Frame onSignOut={onSignOut} />,
      children: [
        { path: "/", element: <HomePage /> },
        { path: "/playlists", element: <PlaylistsPage /> },
        { path: "/playlists/:id", element: <PlaylistPage /> },
        { path: "/artists", element: <ArtistsPage /> },
        { path: "/artists/:id", element: <ArtistPage /> },
        { path: "/albums", element: <AlbumsPage /> },
        { path: "/albums/:id", element: <AlbumPage /> },
        { path: "/videos", element: <VideosPage /> },
        { path: "/videos/:id", element: <VideoPage /> },
        { path: "/shows/:id", element: <ShowPage /> },
        { path: "/downloads", element: <DownloadsPage /> },
        { path: "/library", element: <LibraryPage onSignOut={onSignOut} /> },
        { path: "/search", element: <SearchPage /> },
      ],
    },
  ]);

// What one sign-in keeps. Leaving stops the router here and not in an effect's clean-up, which StrictMode
// runs once at the start too, and a stopped router never hears Back.
function newVisit(server: Server, onSignedOut: Leave) {
  const leave: Leave = (note) => {
    router.dispose();
    onSignedOut(note);
  };
  const signOut = (note?: string) => {
    forgetQueue(localStorage);
    window.location.hash = "";
    leave(note);
  };
  const router = newRouter(() => {
    server.signOut().then(
      () => signOut(),
      () => signOut(NOT_TOLD),
    );
  });
  // A lost sign-in is heard from a change as it is from a question.
  const heard = <T,>(change: Promise<T>) =>
    change.catch((error: unknown) => {
      if (isSignedOut(error)) leave(wordsFor(error));
      throw error;
    });
  const watched: Server = {
    ...server,
    change: (...asked) => heard(server.change(...asked)),
    setCover: (...asked) => heard(server.setCover(...asked)),
    uploads: {
      ...server.uploads,
      hear: (ear) =>
        server.uploads.hear({
          ...ear,
          changed: (news) => {
            ear.changed(news);
            const lost = news.uploads.find(({ progress }) => progress.kind === "failed" && isSignedOut(progress.error));
            if (lost?.progress.kind === "failed") leave(wordsFor(lost.progress.error));
          },
        }),
    },
    downloads: {
      ...server.downloads,
      hear: (ear) =>
        server.downloads.hear((news) => {
          ear(news);
          const lost = news.downloads.find(({ keeping }) => keeping.kind === "failed" && isSignedOut(keeping.error));
          if (lost?.keeping.kind === "failed") leave(wordsFor(lost.keeping.error));
        }),
    },
  };
  return {
    server: watched,
    client: newClient(leave),
    places: new Places(),
    film: { current: null as FilmControls | null },
    router,
    leave,
  };
}

// Everything behind the sign-in. It is made anew for each person, so nothing of the last one stays.
export function SignedIn({ onSignedOut }: { onSignedOut: Leave }) {
  const outside = useServer();
  const [{ server, client, places, film, router, leave }] = useState(() => newVisit(outside, onSignedOut));
  // Pages that couldn't reach the server try again once the computer is back on a network. The query
  // client's own way needs to have heard the connection go, and an app opened without one never did.
  useEffect(() => {
    const onBack = () =>
      void client.refetchQueries({ type: "active", predicate: ({ state }) => isOffline(state.error) });
    window.addEventListener("online", onBack);
    return () => window.removeEventListener("online", onBack);
  }, [client]);

  return (
    <ServerProvider value={server}>
      <QueryClientProvider client={client}>
        <DownloadsProvider>
          <PlayerProvider>
            <PlayerWatch onSignedOut={leave} />
            <PlacesProvider value={places}>
              <FilmProvider value={film}>
                <RouterProvider router={router} />
              </FilmProvider>
            </PlacesProvider>
          </PlayerProvider>
        </DownloadsProvider>
      </QueryClientProvider>
    </ServerProvider>
  );
}

// A song's link is asked for outside the queries, and can be what finds the session ended.
function PlayerWatch({ onSignedOut }: { onSignedOut: Leave }) {
  const { trouble } = usePlayer();
  useEffect(() => {
    if (isSignedOut(trouble)) onSignedOut(wordsFor(trouble));
  }, [trouble, onSignedOut]);
  return null;
}
