import type { MouseEvent, ReactNode } from "react";
import { hasCommandKey } from "../lib/platform";
import { keysFor, type Action } from "../lib/shortcuts";

// A button that is only an icon. Its name and keys show in a tooltip, on resting there or on focus.
export function IconButton({
  label,
  action,
  children,
  onClick,
  disabled,
  on = false,
  tip = "above",
  className = "",
}: {
  label: string;
  // The same thing from the keyboard.
  action?: Action;
  children: ReactNode;
  onClick(event: MouseEvent): void;
  disabled?: boolean;
  // For a button that stays on: shuffle, the queue.
  on?: boolean;
  tip?: "above" | "above-right" | "below" | "below-left" | "left";
  className?: string;
}) {
  const keys = action && keysFor(action, hasCommandKey);
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`icon-button ${on ? "text-primary-strong" : "text-muted hover:text-ink"} ${className}`}
    >
      {children}
      <span aria-hidden="true" className={`tip tip-${tip}`}>
        {label}
        {keys && <kbd>{keys}</kbd>}
      </span>
    </button>
  );
}

export function TextButton({
  children,
  onClick,
  main = false,
  danger = false,
  submits = false,
  first = false,
  disabled,
}: {
  children: ReactNode;
  onClick?(): void;
  main?: boolean;
  danger?: boolean;
  // Answers the dialog it is in, as Return does.
  submits?: boolean;
  // Has the focus when its dialog opens, unless there is a field.
  first?: boolean;
  disabled?: boolean;
}) {
  const look = danger
    ? "bg-danger text-canvas hover:bg-danger-hover"
    : main
      ? "bg-primary text-on-primary hover:bg-primary-hover"
      : "bg-raised text-ink hover:bg-raised-strong";
  return (
    <button
      type={submits ? "submit" : "button"}
      data-first={first || undefined}
      onClick={onClick}
      disabled={disabled}
      className={`flex h-8 touch:h-11 items-center gap-2 rounded-md px-3 font-semibold whitespace-nowrap disabled:opacity-40 ${look}`}
    >
      {children}
    </button>
  );
}
