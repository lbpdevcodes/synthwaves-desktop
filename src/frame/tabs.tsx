import { Link, useLocation } from "react-router";
import { DownloadIcon, HomeIcon, PlaylistsIcon, VideosIcon } from "../components/icons";
import { useDownloads } from "../downloads";

// Each with the pages it leads to, where it stays lit.
const TABS = [
  { to: "/", name: "Home", Icon: HomeIcon, over: [] },
  { to: "/library", name: "Library", Icon: PlaylistsIcon, over: ["/playlists", "/artists", "/albums"] },
  { to: "/videos", name: "Videos", Icon: VideosIcon, over: ["/shows"] },
  { to: "/downloads", name: "Downloads", Icon: DownloadIcon, over: [] },
];

// The foot of a phone's window, in place of the sidebar.
export function Tabs() {
  const { pathname } = useLocation();
  const { going, left } = useDownloads();
  const isAt = (to: string) => pathname === to || (to !== "/" && pathname.startsWith(`${to}/`));
  return (
    <nav aria-label="Tabs" className="tabs">
      {TABS.map(({ to, name, Icon, over }) => (
        <Link
          key={to}
          to={to}
          draggable={false}
          aria-current={[to, ...over].some(isAt) ? "page" : undefined}
          aria-label={name}
        >
          <span className="relative">
            <Icon className="size-6" />
            {to === "/downloads" && going && <span className="tab-count">{left.length}</span>}
          </span>
          {name}
        </Link>
      ))}
    </nav>
  );
}
