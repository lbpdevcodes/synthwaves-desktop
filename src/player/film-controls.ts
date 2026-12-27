import { createContext, useContext, type RefObject } from "react";
import type { Controls } from "./media-session";

export interface FilmControls extends Controls {
  toggle(): void;
}

// The open video, for as long as there is one. The keys, the menu bar and the media keys work it, and
// not the music.
const Film = createContext<RefObject<FilmControls | null>>({ current: null });

export const FilmProvider = Film.Provider;
export const useOpenFilm = () => useContext(Film);
