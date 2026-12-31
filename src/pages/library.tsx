import type { ReactNode } from "react";
import { Link } from "react-router";
import { AlbumsIcon, ArtistsIcon, PlaylistsIcon, UploadIcon } from "../components/icons";
import { PageTitle, Shelf } from "../components/page";
import { PinPicture, usePinnedPlaylists } from "../frame/pins";
import { useServer } from "../lib/context";

const PLACES = [
  { to: "/playlists", name: "Playlists", Icon: PlaylistsIcon },
  { to: "/artists", name: "Artists", Icon: ArtistsIcon },
  { to: "/albums", name: "Albums", Icon: AlbumsIcon },
];

// What the sidebar holds, for a window with no room for one.
export function LibraryPage({ onSignOut }: { onSignOut(): void }) {
  const { uploads } = useServer();
  const pinned = usePinnedPlaylists();
  return (
    <>
      <PageTitle>Library</PageTitle>
      <ul className="pb-7">
        {PLACES.map(({ to, name, Icon }) => (
          <Entry key={to} to={to} icon={<Icon className="size-6" />} name={name} />
        ))}
      </ul>
      {pinned.length > 0 && (
        <Shelf title="Pinned">
          <ul>
            {pinned.map((playlist) => (
              <Entry
                key={playlist.id}
                to={`/playlists/${playlist.id}`}
                icon={<PinPicture playlist={playlist} className="size-6" />}
                name={playlist.name}
              />
            ))}
          </ul>
        </Shelf>
      )}
      <button type="button" onClick={() => void uploads.choose("files")} className="library-entry">
        <UploadIcon className="size-6" /> Upload music…
      </button>
      <button type="button" onClick={onSignOut} className="library-entry text-muted">
        Sign out
      </button>
    </>
  );
}

const Entry = ({ to, icon, name }: { to: string; icon: ReactNode; name: string }) => (
  <li>
    <Link to={to} draggable={false} className="library-entry">
      {icon}
      <span className="min-w-0 flex-1 truncate">{name}</span>
    </Link>
  </li>
);
