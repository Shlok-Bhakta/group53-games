import { timeLeft, type StonksState } from "../../../convex/stonks/state";
import type { GameSummary } from "../summary";

export const stonksSummary: GameSummary = {
  lastMove: (match) => {
    const s = match.state as StonksState | null;
    return s && `${timeLeft(s.endsAt, Date.now()).toLowerCase()}, ${s.name}`;
  },
  points: (match, seat) => {
    const s = match.state as StonksState | null;
    const final = s?.final.find((f) => f.u === match.players[seat]?.userId);
    return final ? Math.round(final.worth) : null;
  },
  pointsUnit: "dollars",
};
