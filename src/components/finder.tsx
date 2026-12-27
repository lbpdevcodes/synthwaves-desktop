import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

export interface Goal {
  key: string;
  name: string;
  kind: string;
}

// A field, and under it what fits the words typed. The arrows choose, and Return takes the one chosen.
export function Finder<T extends Goal>({
  label,
  placeholder,
  typed,
  onTyped,
  goals,
  onPick,
  onLeave,
  children,
}: {
  label: string;
  placeholder: string;
  typed: string;
  onTyped(typed: string): void;
  goals: T[];
  onPick(goal: T): void;
  onLeave(): void;
  // Said under the list.
  children?: ReactNode;
}) {
  const id = useId();
  const [at, setAt] = useState(0);
  const chosen = Math.min(at, goals.length - 1);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  useEffect(() => document.getElementById(`${id}-${chosen}`)?.scrollIntoView?.({ block: "nearest" }), [id, chosen]);

  const onKeyDown = (event: KeyboardEvent) => {
    const moves: Record<string, () => void> = {
      ArrowDown: () => setAt((chosen + 1) % Math.max(goals.length, 1)),
      ArrowUp: () => setAt((chosen + goals.length - 1) % Math.max(goals.length, 1)),
      Enter: () => goals[chosen] && onPick(goals[chosen]),
      Escape: onLeave,
      // There is only the field to be in.
      Tab: () => undefined,
    };
    const move = event.metaKey || event.ctrlKey ? undefined : moves[event.key];
    if (!move) return;
    event.preventDefault();
    move();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-media/50"
      onMouseDown={(event) => event.target === event.currentTarget && onLeave()}
    >
      <div role="dialog" aria-modal="true" aria-label={label} className="finder" onKeyDown={onKeyDown}>
        <input
          ref={input}
          role="combobox"
          aria-label={label}
          aria-expanded={goals.length > 0}
          aria-controls={`${id}-list`}
          aria-activedescendant={goals[chosen] ? `${id}-${chosen}` : undefined}
          placeholder={placeholder}
          value={typed}
          onChange={(event) => {
            onTyped(event.target.value);
            setAt(0);
          }}
          spellCheck={false}
          autoComplete="off"
        />
        <ul id={`${id}-list`} role="listbox" aria-label={label}>
          {goals.map((goal, index) => (
            <li
              key={goal.key}
              id={`${id}-${index}`}
              role="option"
              aria-selected={index === chosen}
              onMouseMove={() => setAt(index)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onPick(goal)}
            >
              <span className="truncate font-medium">{goal.name}</span>
              <span className="ml-auto max-w-1/2 shrink-0 truncate text-muted">{goal.kind}</span>
            </li>
          ))}
        </ul>
        {children}
      </div>
    </div>
  );
}
