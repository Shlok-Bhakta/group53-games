import type { ConnectState } from "../../../convex/connect/engine";
import type { GameSummary } from "../summary";

export const connectSummary: GameSummary = {
  lastMove: (match) => {
    const last = (match.state as ConnectState | null)?.moves.at(-1);
    return last ? `${last.kind === "pop" ? "popped column" : "column"} ${last.col + 1}` : null;
  },
  points: () => null,
  pointsUnit: "pts",
};
