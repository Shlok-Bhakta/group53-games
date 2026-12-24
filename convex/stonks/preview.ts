import type { PreviewBoard } from "../previews";
import { START_CASH } from "./trade";
import type { StonksState } from "./state";

export const stonksPreview: PreviewBoard = async (ctx, m, players) => {
  const st = m.state as StonksState | null;
  const last = await ctx.db
    .query("stockWorth")
    .withIndex("by_game_t", (q) => q.eq("game", m._id))
    .order("desc")
    .first();
  const start = m.settings?.cash ?? START_CASH;
  return {
    seats: m.players.length,
    points: null,
    board: [],
    toMove: null,
    stonks: st
      ? {
          name: st.name,
          endsAt: st.endsAt,
          start,
          worths: players.map((p) => last?.worths.find((w) => w.u === p.userId)?.w ?? start),
          out: players.map((p) => st.out.includes(p.userId)),
        }
      : null,
  };
};
