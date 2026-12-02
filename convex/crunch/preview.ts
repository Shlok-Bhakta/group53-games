import type { PreviewBoard } from "../previews";
import type { CrunchState } from "./engine";

export const crunchPreview: PreviewBoard = async (_ctx, m) => {
  const st = m.state as CrunchState | null;
  return {
    seats: m.players.length,
    points: st ? st.players.map((p) => p.score) : null,
    board: [],
    toMove: null,
    crunch: st
      ? {
          sprint: st.sprint + 1,
          sprints: st.rules.sprints,
          over: st.over,
          score: st.players.map((p) => p.score),
          rate: st.players.map((p) => p.rate),
          done: st.players.map((p) => p.done),
          out: st.players.map((p) => !!p.out),
          ops: st.history.at(-1)?.ops.length ?? 0,
        }
      : null,
  };
};
