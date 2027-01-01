import { settingsOf } from "../modes";
import type { PreviewBoard } from "../previews";
import { megaBoard, smallBoard, ticRules, type TicState } from "./engine";

export const tictactoePreview: PreviewBoard = async (_ctx, m) => {
  const rules = ticRules(settingsOf(m.mode, m.settings));
  const state = (m.state as TicState | null) ?? { moves: [] };
  const mega = rules.mega ? megaBoard(state) : null;
  const { marks, turn } = mega ?? smallBoard(state, rules);
  return {
    seats: 2,
    points: null,
    board: null,
    toMove: m.status === "active" ? (m.players[turn].color ?? null) : null,
    tictactoe: { marks: marks.map(({ seat, cell }) => ({ seat, cell })), won: mega?.won ?? null, target: mega?.target ?? null },
  };
};
