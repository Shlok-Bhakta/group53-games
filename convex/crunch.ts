import { v } from "convex/values";
import { internalMutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { mutation } from "./lib/refusals";
import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { getAuthUserId } from "@convex-dev/auth/server";
import { finishBySeats } from "./matches";
import { settingsOf } from "./modes";
import { notifyMatch } from "./notify";
import type { GameHooks } from "./games";
import { SEAT_COLORS, seatOf, seated } from "./lib/seats";
import { displayName } from "./lib/people";
import { readSecret, writeSecret } from "./lib/secrets";
import { startPushes } from "./lib/turns";
import { STYLES, playSprint } from "./crunch/bot";
import {
  act as step,
  alive,
  closeSprint,
  isOp,
  isPerk,
  leave,
  newGame,
  shipped,
  sprintDone,
  standings,
  startedSprint,
  waitingOn,
  watched,
  type Action,
  type CrunchState,
  type Desk,
  type Round,
  type Rules,
  type Watched,
} from "./crunch/engine";
import { sprintPush } from "./crunch/text";

export const REMIND_MS = 6 * 60 * 60 * 1000;
const REMIND_LATER_MS = 12 * 60 * 60 * 1000;
const EAGER_REMINDERS = 2;
const HOUR_MS = 60 * 60 * 1000;
const MAX_ACTIONS = 400;
const TIME_UP = "Time's up on this sprint.";
const STALE = "That changed while you were looking. Try again.";

export function rulesOf(mode: string, raw: Doc<"matches">["settings"]): Rules {
  const s = settingsOf(mode, raw);
  return { sprints: s.sprints, ops: s.ops === 1 };
}

const sprintHours = (match: Doc<"matches">) => settingsOf(match.mode, match.settings).sprintTime ?? 0;
const deadlineFor = (match: Doc<"matches">) => (sprintHours(match) ? Date.now() + sprintHours(match) * HOUR_MS : null);

const desksOf = (ctx: QueryCtx, match: Doc<"matches">) =>
  Promise.all(match.players.map((p) => readSecret<Desk | null>(ctx, match._id, p.userId, null)));

async function allDesks(ctx: QueryCtx, match: Doc<"matches">): Promise<Desk[]> {
  const desks = await desksOf(ctx, match);
  return desks.map((d) => {
    if (!d) throw new Error("This game has lost a desk.");
    return d;
  });
}

const idsOf = (match: Doc<"matches">, s: CrunchState) => waitingOn(s).map((i) => match.players[i].userId);

function reasonFor(match: Doc<"matches">, s: CrunchState) {
  if (alive(s).length < 2) return match.players.length === 2 ? "resign" : "last_player";
  return "sprints";
}

async function save(ctx: MutationCtx, match: Doc<"matches">, s: CrunchState) {
  const patch = { state: s, waitingOn: idsOf(match, s), turn: undefined, moveCount: match.moveCount + 1, lastActivityAt: Date.now() };
  await ctx.db.patch(match._id, patch);
  const after = { ...match, ...patch };
  if (s.over) await finishBySeats(ctx, after, standings(s), reasonFor(match, s));
  return after;
}

async function armSprint(ctx: MutationCtx, match: Doc<"matches">, s: CrunchState) {
  if (s.deadline) await ctx.scheduler.runAt(s.deadline, internal.crunch.deadline, { id: match._id, sprint: s.sprint });
  await ctx.scheduler.runAfter(REMIND_MS, internal.crunch.remind, { id: match._id, sprint: s.sprint, strikes: 0 });
}

async function nudgeLast(ctx: MutationCtx, before: Doc<"matches">, after: Doc<"matches">, s: CrunchState) {
  const was = before.waitingOn ?? [];
  const now = after.waitingOn ?? [];
  if (now.length !== 1 || was.length < 2 || s.players.length < 3) return;
  await notifyMatch(ctx, now[0], after, {
    title: "Everyone's waiting on you",
    body: `Sprint ${s.sprint + 1} ships as soon as you do.`,
  });
}

async function tellSprint(ctx: MutationCtx, match: Doc<"matches">, s: CrunchState, round: Round) {
  const names = await Promise.all(match.players.map((p) => displayName(ctx, p.userId)));
  for (const seat of alive(s)) await notifyMatch(ctx, match.players[seat].userId, match, sprintPush(s, seat, round, names));
}

function covered(s: CrunchState, desk: Desk, seat: number): Desk {
  try {
    return playSprint(s, desk, seat, STYLES.intern, Math.random);
  } catch {
    return step(s, desk, seat, { t: "ship" });
  }
}

async function resolve(ctx: MutationCtx, match: Doc<"matches">, s0: CrunchState, force = false) {
  const desks = await allDesks(ctx, match);
  const late = force ? waitingOn(s0) : [];
  let s = s0;
  for (const seat of late) {
    desks[seat] = covered(s, desks[seat], seat);
    s = shipped(s, seat);
  }
  const r = closeSprint(s, desks, Math.random, late);
  if (!r.s.over) r.s.deadline = deadlineFor(match);
  for (const [i, p] of match.players.entries()) await writeSecret(ctx, match._id, p.userId, r.desks[i]);
  const after = await save(ctx, match, r.s);
  if (r.s.over) return after;
  await armSprint(ctx, after, r.s);
  await tellSprint(ctx, after, r.s, r.round);
  return after;
}

export const crunchHooks: GameHooks = {
  seats: (_mode, n) => SEAT_COLORS.slice(0, n),
  start: async (ctx, match) => {
    const { s, desks } = newGame(match.players.length, rulesOf(match.mode, match.settings), Math.random);
    s.deadline = deadlineFor(match);
    for (const [i, p] of match.players.entries()) await writeSecret(ctx, match._id, p.userId, desks[i]);
    const after = await save(ctx, match, s);
    await armSprint(ctx, after, s);
    await startPushes(ctx, after, () => ({
      title: "Crunch is on",
      body: `Sprint 1 is up. ${s.rules.sprints} sprints, most lines shipped wins.`,
    }));
  },
  resign: async (ctx, match, userId) => {
    const seat = seatOf(match, userId);
    const s0 = match.state as CrunchState;
    if (seat < 0 || s0.players[seat].out) return;
    const s = leave(s0, seat);
    if (!s.over && sprintDone(s)) await resolve(ctx, match, s);
    else await save(ctx, match, s);
  },
  timeout: async () => {},
  timeoutWarning: "",
};

export async function actAs(ctx: MutationCtx, id: Id<"matches">, sprint: number, seq: number, actions: Action[], as?: Id<"users">) {
  const { userId, match, seat } = await seated(ctx, id, { game: "crunch", as });
  const s0 = match.state as CrunchState;
  const desk0 = await readSecret<Desk | null>(ctx, id, userId, null);
  if (!desk0 || s0.sprint !== sprint || desk0.seq !== seq) throw new Error(STALE);
  if (s0.deadline && Date.now() >= s0.deadline) throw new Error(TIME_UP);
  if (actions.length > MAX_ACTIONS) throw new Error("That's too much at once.");
  if (!actions.length) return { seq };
  let desk = desk0;
  for (const a of actions) desk = step(s0, desk, seat, a);
  await writeSecret(ctx, id, userId, desk);
  if (!desk.done) return { seq: desk.seq };
  const s = shipped(s0, seat);
  if (sprintDone(s)) await resolve(ctx, match, s);
  else await nudgeLast(ctx, match, await save(ctx, match, s), s);
  return { seq: desk.seq };
}

const action = v.union(
  v.object({ t: v.literal("run"), min: v.number() }),
  v.object({ t: v.literal("tap"), n: v.number() }),
  v.object({ t: v.literal("buy"), gen: v.number(), n: v.number() }),
  v.object({ t: v.literal("up"), key: v.string() }),
  v.object({ t: v.literal("perk"), perk: v.string() }),
  v.object({ t: v.literal("op"), op: v.string(), target: v.number() }),
  v.object({ t: v.literal("unop"), at: v.number() }),
  v.object({ t: v.literal("rewrite") }),
  v.object({ t: v.literal("night") }),
  v.object({ t: v.literal("ship") }),
);

export const act = mutation({
  args: { id: v.id("matches"), sprint: v.number(), seq: v.number(), actions: v.array(action) },
  handler: async (ctx, { id, sprint, seq, actions }) => {
    const checked: Action[] = actions.map((a) => {
      if (a.t === "perk") {
        if (!isPerk(a.perk)) throw new Error("That perk isn't on offer.");
        return { t: "perk", perk: a.perk };
      }
      if (a.t === "op") {
        if (!isOp(a.op)) throw new Error("That's not an op.");
        return { t: "op", op: a.op, target: a.target };
      }
      return a;
    });
    return await actAs(ctx, id, sprint, seq, checked);
  },
});

export const board = query({
  args: { id: v.id("matches") },
  handler: async (ctx, { id }) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return null;
    const match = await ctx.db.get(id);
    if (!match || !match.mode.startsWith("crunch:") || match.status === "waiting") return null;
    const s = match.state as CrunchState | null;
    if (!s) return null;
    const seat = seatOf(match, userId);
    const desks = await desksOf(ctx, match);
    const mine = seat >= 0 ? desks[seat] : null;
    const seeOthers = s.over || (!!mine?.done && !s.players[seat].out);
    const others: (Watched | null)[] = desks.map((d, i) => (d && i !== seat && seeOthers ? watched(d) : null));
    const started = desks.map((d) => !!d && startedSprint(d));
    return { sprint: s.sprint, seat, desk: mine, others, started };
  },
});

export const deadline = internalMutation({
  args: { id: v.id("matches"), sprint: v.number() },
  handler: async (ctx, { id, sprint }) => {
    const match = await ctx.db.get(id);
    if (!match || match.status !== "active") return;
    const s = match.state as CrunchState;
    if (s.over || s.sprint !== sprint) return;
    await resolve(ctx, match, s, true);
  },
});

export const remind = internalMutation({
  args: { id: v.id("matches"), sprint: v.number(), strikes: v.number() },
  handler: async (ctx, { id, sprint, strikes }) => {
    const match = await ctx.db.get(id);
    if (!match || match.status !== "active") return;
    const s = match.state as CrunchState;
    if (s.over || s.sprint !== sprint) return;
    const left = s.deadline ? s.deadline - Date.now() : null;
    const hours = left === null ? null : Math.max(1, Math.round(left / HOUR_MS));
    for (const seat of waitingOn(s)) {
      await notifyMatch(ctx, match.players[seat].userId, match, {
        title: `Sprint ${s.sprint + 1} is waiting`,
        body: hours ? `${hours}h left, then the intern ships it for you.` : "Your sprint is still open.",
      });
    }
    const wait = strikes + 1 >= EAGER_REMINDERS ? REMIND_LATER_MS : REMIND_MS;
    if (left !== null && left <= wait) return;
    await ctx.scheduler.runAfter(wait, internal.crunch.remind, { id, sprint, strikes: strikes + 1 });
  },
});
