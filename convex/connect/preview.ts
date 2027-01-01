import { settingsOf } from "../modes";
import type { PreviewBoard } from "../previews";
import { boardOf, connectRules, type ConnectState } from "./engine";

export const connectPreview: PreviewBoard = async (_ctx, m) => {
  const rules = connectRules(settingsOf(m.mode, m.settings));
  const { discs, turn, four } = boardOf((m.state as ConnectState | null) ?? { moves: [] }, rules);
  return {
    seats: 2,
    points: null,
    board: null,
    toMove: m.status === "active" ? (m.players[turn].color ?? null) : null,
    connect: { w: rules.w, h: rules.h, discs: discs.map(({ id, seat, col, row }) => ({ seat, col, row, won: four.includes(id) })) },
  };
};
