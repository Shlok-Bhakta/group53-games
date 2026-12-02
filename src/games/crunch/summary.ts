import type { CrunchState } from "../../../convex/crunch/engine";
import type { GameSummary } from "../summary";

export const crunchSummary: GameSummary = {
  lastMove: (match) => {
    const s = match.state as CrunchState | null;
    if (!s) return null;
    return s.over ? `${s.history.length} sprints` : `Sprint ${s.sprint + 1} of ${s.rules.sprints}`;
  },
  points: (match, seat) => {
    const s = match.state as CrunchState | null;
    return s?.players[seat]?.score ?? null;
  },
  pointsUnit: "lines",
};
