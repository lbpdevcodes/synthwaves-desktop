import { useRef, useState } from "react";
import { IconButton } from "./buttons";
import { MoreIcon } from "./icons";
import { Menu, type MenuItem, type MenuPlace } from "./menu";

// What else can be done with the thing the page is about.
export function MoreButton({ items }: { items(): MenuItem[] }) {
  const [place, setPlace] = useState<MenuPlace | null>(null);
  const beside = useRef<HTMLSpanElement>(null);
  return (
    <span ref={beside}>
      <IconButton
        label="More"
        onClick={(event) => {
          const { left, bottom } = event.currentTarget.getBoundingClientRect();
          setPlace({ x: left, y: bottom + 4 });
        }}
      >
        <MoreIcon />
      </IconButton>
      {place && (
        <Menu
          place={place}
          items={items()}
          onClose={() => {
            setPlace(null);
            beside.current?.querySelector("button")?.focus();
          }}
        />
      )}
    </span>
  );
}
