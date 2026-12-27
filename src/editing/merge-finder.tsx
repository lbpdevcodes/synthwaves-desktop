import { useState } from "react";
import { Finder, type Goal } from "../components/finder";
import { matches } from "../lists/matches";

// As many as somebody would look through before typing more.
const MOST = 50;

export interface Mergeable extends Goal {
  id: number;
}

// Finds what is to be merged into something. Before anything is typed it shows the likely ones.
export function MergeFinder({
  label,
  placeholder,
  all,
  likely,
  onPick,
  onLeave,
}: {
  label: string;
  placeholder: string;
  all: Mergeable[];
  likely: Mergeable[];
  onPick(one: Mergeable): void;
  onLeave(): void;
}) {
  const [typed, setTyped] = useState("");
  const words = typed.trim();
  const goals = (words ? matches(all, words, ({ name, kind }) => `${name} ${kind}`) : likely).slice(0, MOST);
  return (
    <Finder
      label={label}
      placeholder={placeholder}
      typed={typed}
      onTyped={setTyped}
      goals={goals}
      onPick={onPick}
      onLeave={onLeave}
    >
      {goals.length === 0 && <p>{words ? `Nothing starts with “${words}”.` : "Type the first letters of its name."}</p>}
    </Finder>
  );
}
