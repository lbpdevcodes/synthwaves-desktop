import { useRef, useState } from "react";
import { ChevronDownIcon } from "./icons";
import { Menu, type MenuPlace } from "./menu";

// A button that says what is chosen, and opens a menu of the rest.
export function Choice<T extends string | null>({
  label,
  chosen,
  options,
  onChoose,
}: {
  label: string;
  chosen: T;
  options: { value: T; name: string }[];
  onChoose(value: T): void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState<MenuPlace | null>(null);
  const name = options.find(({ value }) => value === chosen)?.name ?? "";
  return (
    <>
      <button
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={menu !== null}
        onClick={() => {
          const { left, bottom } = button.current!.getBoundingClientRect();
          setMenu({ x: left, y: bottom + 4 });
        }}
        className="flex h-8 touch:h-11 items-center gap-1.5 rounded-md bg-raised px-3 whitespace-nowrap hover:bg-raised-strong"
      >
        <span className="text-muted">{label}:</span> {name}
        <ChevronDownIcon className="size-4 text-muted" />
      </button>
      {menu && (
        <Menu
          place={menu}
          items={options.map(({ value, name }) => ({ name, on: value === chosen, onPick: () => onChoose(value) }))}
          onClose={() => {
            setMenu(null);
            button.current?.focus();
          }}
        />
      )}
    </>
  );
}
