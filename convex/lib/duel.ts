import type { MutationCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import type { GameHooks } from "../games";
import { finish } from "../matches";
import { MODES, type ModeKey } from "../modes";
import { displayName } from "./people";
import { opponentsOf } from "./seats";
import { scheduleReminder, startPushes, passTurn } from "./turns";

type Ending = { winner: number | null; reason: string };

export async function playDuel(
  ctx: MutationCtx,
  match: Doc<"matches">,
  { state, by, end, push }: { state: unknown; by: Id<"users">; end: Ending | null; push: { title: string; body: string } },
) {
  if (!end) return void (await passTurn(ctx, match, { state, turn: opponentsOf(match, by)[0], by, push }));
  const moveCount = match.moveCount + 1;
  await ctx.db.patch(match._id, { state, moveCount, lastActivityAt: Date.now() });
  await finish(
    ctx,
    { ...match, state, moveCount },
    { winners: end.winner === null ? [] : [match.players[end.winner].userId], draw: end.winner === null, reason: end.reason },
  );
}

export function duelHooks(colors: readonly [string, string], firstState: () => unknown): GameHooks {
  const lose = (reason: string) => async (ctx: MutationCtx, match: Doc<"matches">, userId: Id<"users">) =>
    await finish(ctx, match, { winners: opponentsOf(match, userId), draw: false, reason });
  return {
    seats: () => colors,
    start: async (ctx, match) => {
      const [first, second] = match.players.map((p) => p.userId);
      await ctx.db.patch(match._id, { state: firstState(), turn: first });
      const title = `${MODES[match.mode as ModeKey].title} is on`;
      const bodies = new Map([
        [first, `You go first against ${await displayName(ctx, second)}.`],
        [second, `${await displayName(ctx, first)} goes first.`],
      ]);
      await startPushes(ctx, match, (p) => ({ title: title[0].toUpperCase() + title.slice(1), body: bodies.get(p.userId)! }));
      await scheduleReminder(ctx, match._id, 0);
    },
    resign: lose("resign"),
    timeout: lose("timeout"),
    timeoutWarning: "or you time out",
  };
}
