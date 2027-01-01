import { boardAt, squareAt, squareName, type TicState } from "../../../convex/tictactoe/engine";
import { settingsOf } from "../../../convex/modes";
import type { GameSummary } from "../summary";

export const ticSummary: GameSummary = {
  lastMove: (match) => {
    const cell = (match.state as TicState | null)?.moves.at(-1);
    if (cell === undefined) return null;
    const square = squareName(squareAt(cell));
    return settingsOf(match.mode, match.settings).mega ? `${squareName(boardAt(cell))} board, ${square}` : square;
  },
  points: () => null,
  pointsUnit: "pts",
};
