import { useSyncExternalStore, type ReactNode } from "react";
import type { GameKey } from "../convex/modes";

export type GameTheme = { id: string; name: string; art: () => ReactNode };
type Picks = Partial<Record<GameKey, string>>;

const KEY = "game-themes";

function saved(): Picks {
  try {
    const picks: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return picks && typeof picks === "object" ? picks : {};
  } catch {
    return {};
  }
}

let picks = saved();
const listeners = new Set<() => void>();

export function setGameTheme(game: GameKey, id: string) {
  picks = { ...picks, [game]: id };
  localStorage.setItem(KEY, JSON.stringify(picks));
  listeners.forEach((l) => l());
}

export function useGameTheme<T extends GameTheme>(game: GameKey, themes: readonly [T, ...T[]]): T {
  const id = useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => picks[game],
  );
  return themes.find((t) => t.id === id) ?? themes[0];
}
