import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { boardOf, connectRules, play, type ConnectState } from "./connect/engine";
import { duelHooks, playDuel } from "./lib/duel";
import { displayName } from "./lib/people";
import { mutation } from "./lib/refusals";
import { onTurn } from "./lib/seats";
import { settingsOf } from "./modes";

export const connectHooks = duelHooks(["red", "yellow"], (): ConnectState => ({ moves: [] }));

const rulesOf = (match: Doc<"matches">) => connectRules(settingsOf(match.mode, match.settings));

export const move = mutation({
  args: { id: v.id("matches"), seen: v.number(), kind: v.union(v.literal("drop"), v.literal("pop")), col: v.number() },
  handler: async (ctx, { id, seen, kind, col }) => {
    const { match, userId } = await onTurn(ctx, id, { game: "connect" });
    const before = match.state as ConnectState;
    if (before.moves.length !== seen) throw new Error("The board changed. Have another look.");
    const rules = rulesOf(match);
    const state = play(before, rules, { kind, col });
    const name = await displayName(ctx, userId);
    await playDuel(ctx, match, {
      state,
      by: userId,
      end: boardOf(state, rules).end,
      push: { title: kind === "drop" ? `${name} dropped in column ${col + 1}` : `${name} popped column ${col + 1}`, body: "Your move." },
    });
  },
});
