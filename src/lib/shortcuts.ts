// Everything the menu bar and the keys can ask for. The menu's items (src-tauri/src/menu.rs) carry the
// same names.
export type Action =
  | "toggle"
  | "next"
  | "previous"
  | "louder"
  | "quieter"
  | "shuffle"
  | "repeat"
  | "queue"
  | "search"
  | "jump"
  | "now_playing"
  | "new_playlist"
  | "upload"
  | "upload_folder"
  | "back"
  | "forward"
  | Section
  | "sign_out";

export const SECTIONS = ["home", "playlists", "artists", "albums", "videos", "downloads"] as const;
export type Section = (typeof SECTIONS)[number];

export type Press = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">;

// What has the focus: a text field, something Space presses, or neither.
export type Focus = "field" | "control" | "page";

// Pressed with Command on a Mac, Control elsewhere.
const ANYWHERE: Record<string, Action> = {
  "1": "home",
  "2": "playlists",
  "3": "artists",
  "4": "albums",
  "5": "videos",
  "6": "downloads",
  "[": "back",
  "]": "forward",
  f: "search",
  k: "jump",
  n: "new_playlist",
  o: "upload",
  "0": "now_playing",
  u: "queue",
};
// A field needs these to move its cursor.
const OUTSIDE_FIELDS: Record<string, Action> = {
  ArrowRight: "next",
  ArrowLeft: "previous",
  ArrowUp: "louder",
  ArrowDown: "quieter",
};

export function actionFor(press: Press, focus: Focus, mac: boolean): Action | null {
  if (press.altKey || press.shiftKey) return null;
  if (press.key === " ") return focus === "page" && !press.metaKey && !press.ctrlKey ? "toggle" : null;
  const [held, other] = mac ? [press.metaKey, press.ctrlKey] : [press.ctrlKey, press.metaKey];
  if (!held || other) return null;
  return ANYWHERE[press.key.toLowerCase()] ?? (focus === "field" ? null : (OUTSIDE_FIELDS[press.key] ?? null));
}

const SIGNS: Record<string, string> = { ArrowRight: "→", ArrowLeft: "←", ArrowUp: "↑", ArrowDown: "↓" };

// An action's keys, as the system writes them in its own menus.
export function keysFor(action: Action, mac: boolean): string | null {
  if (action === "toggle") return "Space";
  const key = Object.entries({ ...ANYWHERE, ...OUTSIDE_FIELDS }).find(([, does]) => does === action)?.[0];
  return key ? `${mac ? "⌘" : "Ctrl+"}${SIGNS[key] ?? key.toUpperCase()}` : null;
}

export function focusOf(element: Element | null): Focus {
  if (!element) return "page";
  if (element.matches("input:not([type=range]), textarea, select, [contenteditable]")) return "field";
  // A mouse click can leave a button focused; only somebody moving by keyboard means to press it again.
  return element.matches("button:focus-visible, summary:focus-visible") ? "control" : "page";
}
