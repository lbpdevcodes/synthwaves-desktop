import { useState } from "react";

// A choice this computer remembers, such as how loud the music is. What was kept and no longer makes
// sense is as good as nothing.
export function useKept<T>(name: string, first: T, sensible: (value: unknown) => value is T) {
  const key = `synthwaves.${name}`;
  const [value, setValue] = useState<T>(() => {
    try {
      const kept: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
      return sensible(kept) ? kept : first;
    } catch {
      return first;
    }
  });
  const keep = (next: T) => {
    localStorage.setItem(key, JSON.stringify(next));
    setValue(next);
  };
  return [value, keep] as const;
}

export const isYesOrNo = (value: unknown): value is boolean => typeof value === "boolean";

export const isBetween =
  (least: number, most: number) =>
  (value: unknown): value is number =>
    typeof value === "number" && value >= least && value <= most;
