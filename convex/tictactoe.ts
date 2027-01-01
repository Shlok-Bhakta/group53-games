import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { duelHooks, playDuel } from "./lib/duel";
import { displayName } from "./lib/people";
import { mutation } from "./lib/refusals";
import { onTurn } from "./lib/seats";
import { settingsOf } from "./modes";
import { boardAt, endOf, megaBoard, play, squareAt, squareName, ticRules, type TicState } from "./tictactoe/engine";

export const tictactoeHooks = duelHooks(["red", "blue"], (): TicState => ({ moves: [] }));

const rulesOf = (match: Doc<"matches">) => ticRules(settingsOf(match.mode, match.settings));

const askMega = (state: TicState) => {
  const { target } = megaBoard(state);
  return target === null ? "Your move, on any open board." : `Your move, in the ${squareName(target)} board.`;
};

export const move = mutation({
  args: { id: v.id("matches"), seen: v.number(), cell: v.number() },
  handler: async (ctx, { id, seen, cell }) => {
    const { match, userId } = await onTurn(ctx, id, { game: "tictactoe" });
    const before = match.state as TicState;
    if (before.moves.length !== seen) throw new Error("The board changed. Have another look.");
    const rules = rulesOf(match);
    const state = play(before, rules, cell);
    const name = await displayName(ctx, userId);
    const where = `the ${squareName(squareAt(cell))} square${rules.mega ? ` of the ${squareName(boardAt(cell))} board` : ""}`;
    await playDuel(ctx, match, {
      state,
      by: userId,
      end: endOf(state, rules),
      push: { title: `${name} took ${where}`, body: rules.mega ? askMega(state) : "Your move." },
    });
  },
});
