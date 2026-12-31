import { useRef, type KeyboardEvent } from "react";
import { hasCommandKey } from "../lib/platform";
import { findByLetters } from "./letters";
import { all, extendTo, only, type Selection } from "./selection";

const PAGE = 15;
// Letters typed closer together than this are one word.
const REST = 800;

// The keys of a list whose rows can be chosen, several at once. The names are for finding by letters.
export function useRowKeys({
  names,
  selection,
  onSelect,
  onOpen,
  onMenu,
  onAdd,
  onTakeOut,
  onEdit,
  onStep,
}: {
  names(): string[];
  selection: Selection;
  onSelect(selection: Selection): void;
  onOpen(row: number): void;
  onMenu(row: number): void;
  // The chosen rows into a playlist, out of this one, or one place up or down in it.
  onAdd(): void;
  onTakeOut(): void;
  onEdit(): void;
  onStep(step: 1 | -1): void;
}) {
  const typed = useRef({ letters: "", at: 0 });

  const find = (letter: string) => {
    const goesOn = Date.now() - typed.current.at < REST;
    const letters = (goesOn ? typed.current.letters : "") + letter;
    typed.current = { letters, at: Date.now() };
    const found = findByLetters(names(), letters, Math.max(selection.at, 0));
    if (found !== null) onSelect(only(found));
  };
  // A space goes on with a word, and otherwise it is the player's.
  const isLetter = ({ key }: KeyboardEvent) =>
    [...key].length === 1 && (key !== " " || (typed.current.letters !== "" && Date.now() - typed.current.at < REST));

  return (event: KeyboardEvent) => {
    const count = names().length;
    if (!count) return;
    const { at } = selection;
    const go = (row: number) => () => {
      const next = Math.min(Math.max(row, 0), count - 1);
      onSelect(event.shiftKey ? extendTo(selection, next) : only(next));
    };
    const moves: Record<string, () => void> = {
      ArrowDown: go(at + 1),
      ArrowUp: go(at - 1),
      PageDown: go(at + PAGE),
      PageUp: go(at - PAGE),
      Home: go(0),
      End: go(count - 1),
      Enter: () => onOpen(at),
      ContextMenu: () => onMenu(at),
      Delete: onTakeOut,
      Backspace: onTakeOut,
      ...(event.shiftKey && { F10: () => onMenu(at) }),
    };
    const held = hasCommandKey ? event.metaKey : event.ctrlKey;
    let move: (() => void) | undefined;
    const step = { ArrowUp: -1, ArrowDown: 1 }[event.key] as 1 | -1 | undefined;
    if (held && event.key.toLowerCase() === "a") move = event.shiftKey ? onAdd : () => onSelect(all(selection, count));
    else if (held && event.key.toLowerCase() === "i" && !event.shiftKey && !event.altKey) move = onEdit;
    else if (event.altKey && step && !event.metaKey && !event.ctrlKey) move = () => onStep(step);
    else if (event.metaKey || event.ctrlKey || event.altKey) return;
    else move = moves[event.key] ?? (isLetter(event) ? () => find(event.key) : undefined);
    if (!move) return;
    event.preventDefault();
    move();
  };
}
