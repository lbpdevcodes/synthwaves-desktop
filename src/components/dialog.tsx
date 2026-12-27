import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { wordsFor } from "../lib/trouble";
import { TextButton } from "./buttons";

// A file field is worked by a button, and can't have the focus.
const FIELDS = "input:not([type=file]), textarea, select";

// A question over the window. The app's keys stay out of it, and it stays until its answer has worked.
export function Dialog({
  title,
  action,
  danger = false,
  careful = false,
  wide = false,
  keeps = false,
  ready = true,
  onDone,
  onLeave,
  children,
}: {
  title: string;
  // What the button that answers says.
  action: string;
  danger?: boolean;
  // Return alone means Cancel, for what can't be undone.
  careful?: boolean;
  // A long form, which scrolls between its title and its buttons.
  wide?: boolean;
  // Holds what somebody typed, so a click beside it is no way out.
  keeps?: boolean;
  ready?: boolean;
  onDone(): Promise<unknown>;
  onLeave(): void;
  children?: ReactNode;
}) {
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const [busy, setBusy] = useState(false);
  // Known at once, where `busy` waits to be drawn: two quick presses are one answer.
  const answering = useRef(false);
  const [trouble, setTrouble] = useState<unknown>(null);
  useEffect(() => {
    const first = form.current!.querySelector<HTMLElement>(`${FIELDS}, [data-first]`);
    first?.focus();
    if (first instanceof HTMLInputElement) first.select();
  }, []);

  const answer = async () => {
    if (answering.current || !ready) return;
    answering.current = true;
    setBusy(true);
    setTrouble(null);
    try {
      await onDone();
    } catch (error) {
      setTrouble(error);
      answering.current = false;
      setBusy(false);
    }
  };
  const onKeyDown = (event: KeyboardEvent) => {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      if (!busy) onLeave();
    }
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !careful) {
      event.preventDefault();
      void answer();
    }
    if (event.key === "Tab") stayInside(event, form.current!);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-media/50"
      onKeyDown={onKeyDown}
      onMouseDown={(event) => event.target === event.currentTarget && !busy && !keeps && onLeave()}
    >
      <form
        ref={form}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        className={wide ? "dialog dialog-wide" : "dialog"}
        onSubmit={(event) => {
          event.preventDefault();
          void answer();
        }}
      >
        <h2 id={id} className="font-display text-xl font-semibold text-balance">
          {title}
        </h2>
        {wide ? <div className="dialog-body">{children}</div> : children}
        {trouble !== null && (
          <p role="alert" className="text-danger">
            {wordsFor(trouble)}
          </p>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <TextButton first={careful} onClick={onLeave} disabled={busy}>
            Cancel
          </TextButton>
          <TextButton submits main danger={danger} first={!careful} disabled={busy || !ready}>
            {action}
          </TextButton>
        </div>
      </form>
    </div>
  );
}

// Every step is taken here, and not only the last: on a Mac, Tab passes over buttons and would leave.
function stayInside(event: KeyboardEvent, within: HTMLElement) {
  event.preventDefault();
  const all = [...within.querySelectorAll<HTMLElement>(`${FIELDS}, button`)].filter(
    (one) => !(one as HTMLButtonElement).disabled,
  );
  const at = all.indexOf(document.activeElement as HTMLElement);
  all.at((at + (event.shiftKey ? -1 : 1)) % all.length)?.focus();
}
