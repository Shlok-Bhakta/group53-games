import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { Id } from "../../../convex/_generated/dataModel";

export type GameId = Id<"matches"> | undefined;

export const MARKET = "/stonks/market";
const home = (game: GameId) => (game ? `/stonks/${game}` : MARKET);
const under = (game: GameId) => (game ? `/stonks/${game}` : "/stonks");
export const stockPath = (symbol: string, game: GameId) => `${under(game)}/${encodeURIComponent(symbol)}`;
const playerPath = (userId: string, game: GameId) => `${under(game)}/u/${userId}`;

const MATCH_ID = /^[a-z0-9]{20,}$/;
export const isGameId = (id: string): id is Id<"matches"> => MATCH_ID.test(id);

const Trading = createContext<GameId>(undefined);

export function InGame({ game, children }: { game: GameId; children: ReactNode }) {
  return <Trading value={game}>{children}</Trading>;
}

export function useBook() {
  const game = useContext(Trading);
  return useMemo(
    () => ({
      game,
      home: home(game),
      stock: (symbol: string) => stockPath(symbol, game),
      player: (userId: string) => playerPath(userId, game),
    }),
    [game],
  );
}
