import type { ReactNode } from "react";

// Every icon the app draws, on a 24 px grid. Each sits beside or inside something with a name, so all
// are hidden from a screen reader.
const filled = (path: string) =>
  function Icon({ className = "size-5" }: { className?: string }) {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true" className={`shrink-0 fill-current ${className}`}>
        <path d={path} />
      </svg>
    );
  };

const drawn = (shapes: ReactNode) =>
  function Icon({ className = "size-5" }: { className?: string }) {
    return (
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
        className={`shrink-0 fill-none stroke-current stroke-[1.75] ${className}`}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {shapes}
      </svg>
    );
  };

export const PlayIcon = filled("M8 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86A1 1 0 0 0 8 5.14Z");
export const PauseIcon = filled("M7 4h3.5v16H7zM13.5 4H17v16h-3.5z");
export const PreviousIcon = filled("M6 5h2v14H6zM9.5 12 19 5v14z");
export const NextIcon = filled("M16 5h2v14h-2zM14.5 12 5 19V5z");

export const ShuffleIcon = drawn(
  <>
    <path d="M3 7h3.5c2 0 3 1 4 2.5l3 5c1 1.5 2 2.5 4 2.5H21" />
    <path d="M3 17h3.5c1.3 0 2.2-.4 3-1.2M14.5 8.2C15.3 7.4 16.2 7 17.5 7H21" />
    <path d="m18 4 3 3-3 3M18 14l3 3-3 3" />
  </>,
);
const loop = <path d="M17 3l3 3-3 3M4 11V9a3 3 0 0 1 3-3h13M7 21l-3-3 3-3M20 13v2a3 3 0 0 1-3 3H4" />;
export const RepeatIcon = drawn(loop);
export const RepeatOneIcon = drawn(
  <>
    {loop}
    <path d="M11 10.5 12.5 9.5v5" />
  </>,
);
export const QueueIcon = drawn(<path d="M4 6h16M4 12h10M4 18h10M18 12v6l3-3z" />);
export const BackIcon = drawn(<path d="m15 5-7 7 7 7" />);
export const ForwardIcon = drawn(<path d="m9 5 7 7-7 7" />);
export const CloseIcon = drawn(<path d="M6 6l12 12M18 6 6 18" />);

const heart = "M12 20.5S3.5 15.5 3.5 9.3A4.8 4.8 0 0 1 12 6.3a4.8 4.8 0 0 1 8.5 3C20.5 15.5 12 20.5 12 20.5Z";
export const HeartIcon = filled(heart);
export const HeartOutlineIcon = drawn(<path d={heart} />);
export const HomeIcon = drawn(<path d="M4 11 12 4l8 7v9h-5.5v-6h-5v6H4z" />);
export const SearchIcon = drawn(
  <>
    <circle cx="10.5" cy="10.5" r="6.5" />
    <path d="m15.5 15.5 5 5" />
  </>,
);
export const VideosIcon = drawn(
  <>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="m10.5 9 4.5 3-4.5 3z" />
  </>,
);
export const ArtistsIcon = drawn(
  <>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
  </>,
);
export const AlbumsIcon = drawn(
  <>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="2.5" />
  </>,
);
export const PlaylistsIcon = drawn(
  <>
    <path d="M4 6h11M4 11h11M4 16h6" />
    <circle cx="16" cy="17" r="2.5" />
    <path d="M18.5 17V8l2.5 1" />
  </>,
);
const speaker = <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" />;
export const VolumeIcon = drawn(
  <>
    {speaker}
    <path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11" />
  </>,
);
export const MutedIcon = drawn(
  <>
    {speaker}
    <path d="m16 9.5 5 5M21 9.5l-5 5" />
  </>,
);
export const PinIcon = drawn(<path d="M9 4h6l-1 6 3 3H7l3-3zM12 13v7" />);
export const MoreIcon = filled(
  "M5 10.25a1.75 1.75 0 1 0 0 3.5 1.75 1.75 0 0 0 0-3.5ZM12 10.25a1.75 1.75 0 1 0 0 3.5 1.75 1.75 0 0 0 0-3.5ZM19 10.25a1.75 1.75 0 1 0 0 3.5 1.75 1.75 0 0 0 0-3.5Z",
);
export const GridIcon = drawn(<path d="M4.5 4.5h6v6h-6zM13.5 4.5h6v6h-6zM4.5 13.5h6v6h-6zM13.5 13.5h6v6h-6z" />);
export const ListIcon = drawn(<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />);
export const GripIcon = drawn(<path d="M5 9h14M5 15h14" />);
export const PlusIcon = drawn(<path d="M12 5v14M5 12h14" />);
export const SubtitlesIcon = drawn(
  <>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="M7 15h4M14 15h3M7 11.5h2" />
  </>,
);
export const FullScreenIcon = drawn(<path d="M4 9V4h5M20 15v5h-5M15 4h5v5M9 20H4v-5" />);
export const LeaveFullScreenIcon = drawn(<path d="M9 4v5H4M15 20v-5h5M20 9h-5V4M4 15h5v5" />);
export const AirPlayIcon = drawn(<path d="M7 17H4V5h16v12h-3M12 14l5.5 6.5h-11z" />);
export const PictureIcon = drawn(<path d="M20 10V5H4v14h6M13 13h7v6h-7z" />);
// An arrow round, with the seconds inside it.
const skip = (seconds: number, arrow: string) =>
  drawn(
    <>
      <path d={arrow} />
      <text x="12" y="16.2" textAnchor="middle" className="fill-current stroke-none text-[8px] font-bold">
        {seconds}
      </text>
    </>,
  );
export const BackTenIcon = skip(10, "M6.3 7A8.2 8.2 0 1 0 12 4.8H8.5M11 2 8.2 4.8 11 7.6");
export const ForwardThirtyIcon = skip(30, "M17.7 7A8.2 8.2 0 1 1 12 4.8h3.5M13 2l2.8 2.8L13 7.6");
export const DownloadIcon = drawn(<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14" />);
export const UploadIcon = drawn(
  <path d="M12 15.5V4.5m0 0L7.5 9M12 4.5 16.5 9M4.5 15v3a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-3" />,
);
export const ChevronDownIcon = drawn(<path d="m6 9.5 6 6 6-6" />);
export const ChevronUpIcon = drawn(<path d="m6 14.5 6-6 6 6" />);
