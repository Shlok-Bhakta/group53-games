import { v } from "convex/values";
import { internalMutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { mutation } from "./lib/refusals";
import type { Doc, Id } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { finishBySeats } from "./matches";
import { settingsOf } from "./modes";
import { notifyMatch } from "./notify";
import type { GameHooks } from "./games";
import { getAuthUserId } from "@convex-dev/auth/server";
import { SEAT_COLORS, seatOf, seated } from "./lib/seats";
import { displayName } from "./lib/people";
import { mySecret, readSecret, writeSecret } from "./lib/secrets";
import { passTurn, startPushes } from "./lib/turns";
import {
  act as step,
  actor,
  alive,
  fullState,
  handsHidden,
  newGame,
  publicState,
  standings,
  waitingOn,
  type Action,
  type Dev,
  type Game,
  type Held,
  type HexState,
  type Rules,
} from "./hexhaven/engine";
import type { Hand } from "./hexhaven/board";
import { handText, resName, say } from "./hexhaven/text";

export const REMIND_MS = 4 * 60 * 60 * 1000;
const REMIND_LATER_MS = 12 * 60 * 60 * 1000;
const EAGER_REMINDERS = 4;
const SEEN_CHECKED = new Set<Action["k"]>(["buy", "bank", "offer", "plenty", "corner", "road"]);

export function rulesOf(mode: string, raw: Doc<"matches">["settings"]): Rules {
  const s = settingsOf(mode, raw);
  return { points: s.points, limit: s.limit, friendly: s.friendly === 1, balanced: s.balanced === 1, open: s.hands === 1 };
}

type Vault = { deck: Dev[]; res?: Hand[] };
const vaultOf = (stored: Dev[] | Vault): Vault => (Array.isArray(stored) ? { deck: stored } : stored);
const readVault = async (ctx: QueryCtx, id: Id<"matches">) => vaultOf(await readSecret<Dev[] | Vault>(ctx, id, undefined, []));

export async function load(ctx: QueryCtx, match: Doc<"matches">): Promise<Game> {
  const vault = await readVault(ctx, match._id);
  const held = await Promise.all(match.players.map((p) => readSecret<Held[]>(ctx, match._id, p.userId, [])));
  const pub = match.state as HexState;
  return { s: fullState(pub, handsHidden(pub) ? vault.res : undefined), deck: vault.deck, held, events: [] };
}

const vaultFor = (s: HexState, deck: Dev[]): Dev[] | Vault => (handsHidden(s) ? { deck, res: s.players.map((p) => p.res) } : deck);

export async function store(ctx: MutationCtx, match: Doc<"matches">, s: HexState) {
  await writeSecret(ctx, match._id, undefined, vaultFor(s, (await readVault(ctx, match._id)).deck));
  await ctx.db.patch(match._id, { state: publicState(s) });
}

async function save(ctx: MutationCtx, match: Doc<"matches">, before: Game | null, g: Game) {
  const vault = vaultFor(g.s, g.deck);
  const stored = before ? await readSecret<Dev[] | Vault | null>(ctx, match._id, undefined, null) : null;
  if (JSON.stringify(stored) !== JSON.stringify(vault)) await writeSecret(ctx, match._id, undefined, vault);
  for (const [i, p] of match.players.entries())
    if (!before || JSON.stringify(before.held[i]) !== JSON.stringify(g.held[i])) await writeSecret(ctx, match._id, p.userId, g.held[i]);
}

async function commit(ctx: MutationCtx, match: Doc<"matches">, before: Game | null, g: Game, by: Id<"users"> | null) {
  await save(ctx, match, before, g);
  if (g.s.phase.k === "over") {
    const moveCount = match.moveCount + 1;
    const state = publicState(g.s);
    await ctx.db.patch(match._id, { state, moveCount, lastActivityAt: Date.now() });
    const ended = { ...match, state, moveCount };
    const reason = alive(g.s).length > 1 ? "points" : match.players.length === 2 ? "resign" : "last_player";
    await finishBySeats(ctx, ended, standings(g), reason);
    return;
  }
  const turn = match.players[actor(g.s)].userId;
  const { match: after, fresh } = await passTurn(ctx, match, {
    state: publicState(g.s),
    turn,
    by,
    timer: { at: Date.now() + REMIND_MS, fn: internal.hexhaven.remind },
  });
  if (!before) {
    const name = await displayName(ctx, turn);
    await startPushes(ctx, match, (p) => ({
      title: "Catan is on",
      body: p.userId === turn ? "You place first." : `${name} places first.`,
    }));
    return;
  }
  await tell(ctx, after, g, by, fresh);
}

function upNext(s: HexState): { title: string; body: string } {
  const ph = s.phase;
  if (ph.k === "setup")
    return {
      title: "Your turn to settle",
      body: ph.i >= s.players.length ? "Place your second settlement and road." : "Place your first settlement and road.",
    };
  if (ph.k === "discard") return { title: "The robber is here", body: "A 7 came up. Give back half your cards." };
  return { title: "Your turn", body: "Your roll." };
}

async function tell(ctx: MutationCtx, match: Doc<"matches">, g: Game, by: Id<"users"> | null, fresh: boolean) {
  const names = await Promise.all(match.players.map((p) => displayName(ctx, p.userId)));
  const s = g.s;
  const pushes = new Map<number, { rank: number; title: string; body: string }>();
  const put = (seat: number, rank: number, title: string, body: string) => {
    if (seat < 0 || match.players[seat].userId === by || s.players[seat].out) return;
    const had = pushes.get(seat);
    if (!had || had.rank > rank) pushes.set(seat, { rank, title, body });
  };
  for (const e of g.events) {
    if (e.t === "roll" && s.phase.k === "discard")
      for (const seat of waitingOn(s)) {
        const owe = s.phase.owe[seat];
        put(seat, 0, `${names[e.seat]} rolled a 7`, `Give back ${owe} card${owe === 1 ? "" : "s"}.`);
      }
    if (e.t === "offer") {
      const o = e.offer;
      const to = o.to >= 0 ? [o.to] : s.players.map((_, i) => i).filter((i) => i !== o.from);
      for (const seat of to) put(seat, 1, `${names[o.from]} wants to trade`, `Their ${handText(o.give)} for your ${handText(o.get)}.`);
    }
    if (e.t === "steal") put(e.from, 2, `${names[e.seat]} robbed you`, `Their robber took your ${resName(e.r)}.`);
    if (e.t === "play" && e.card === "corner")
      for (const seat of s.players.keys())
        if (seat !== e.seat) put(seat, 2, `${names[e.seat]} played Monopoly on ${resName(e.r ?? 0)}`, "They took every one you had.");
    if (e.t === "traded")
      put(e.offer.from, 3, `${names[e.by]} took your trade`, `Your ${handText(e.offer.give)} for their ${handText(e.offer.get)}.`);
    if (e.t === "untrade" && e.why === "reject" && e.offer.to >= 0)
      put(e.offer.from, 3, `${names[e.by]} turned your trade down`, `Your ${handText(e.offer.give)} for their ${handText(e.offer.get)}.`);
    if (e.t === "untrade" && e.why === "reject" && e.all)
      put(e.offer.from, 3, "Everyone turned your trade down", `Your ${handText(e.offer.give)} for ${handText(e.offer.get)} is off.`);
  }
  if (fresh && s.phase.k !== "discard") {
    const up = actor(s);
    const nameFor = (seat: number) => (seat === up ? "you" : names[seat]);
    const lines = g.events.map((e) => say(e, nameFor)).filter((x): x is string => !!x);
    const next = upNext(s);
    const recap = s.phase.k === "roll" ? lines.slice(-2).join(" ") : "";
    put(up, 0, next.title, recap ? `${recap} ${next.body}` : next.body);
  }
  for (const [seat, p] of pushes) await notifyMatch(ctx, match.players[seat].userId, match, { title: p.title, body: p.body });
}

export const hexhavenHooks: GameHooks = {
  seats: (_mode, n) => SEAT_COLORS.slice(0, n),
  start: async (ctx, match) => {
    const g = newGame(match.players.length, rulesOf(match.mode, match.settings), Math.random);
    await commit(ctx, { ...match, state: g.s }, null, g, null);
  },
  resign: async (ctx, match, userId) => {
    const seat = seatOf(match, userId);
    const s = match.state as HexState;
    if (seat < 0 || s.players[seat].out) return;
    const before = await load(ctx, match);
    await commit(ctx, match, before, step(before, seat, { k: "resign" }), userId);
  },
  timeout: async () => {},
  timeoutWarning: "",
};

export const remind = internalMutation({
  args: { id: v.id("matches"), moveCount: v.number(), strikes: v.optional(v.number()) },
  handler: async (ctx, { id, moveCount, strikes = 0 }) => {
    const match = await ctx.db.get(id);
    if (!match || match.status !== "active" || match.moveCount !== moveCount) return;
    const s = match.state as HexState;
    const ph = s.phase;
    const body =
      ph.k === "setup"
        ? "Everyone's waiting on you to place your settlement."
        : ph.k === "discard"
          ? "A 7 came up. Give back half your cards."
          : ph.k === "roll"
            ? "Everyone's waiting on your roll."
            : "Everyone's waiting on you to finish your turn.";
    for (const seat of waitingOn(s)) await notifyMatch(ctx, match.players[seat].userId, match, { title: "Still your move", body });
    await ctx.scheduler.runAfter(strikes + 1 >= EAGER_REMINDERS ? REMIND_LATER_MS : REMIND_MS, internal.hexhaven.remind, {
      id,
      moveCount,
      strikes: strikes + 1,
    });
  },
});

const counts = v.array(v.number());
export const action = v.union(
  v.object({ k: v.union(v.literal("village"), v.literal("road"), v.literal("town")), at: v.number() }),
  v.object({
    k: v.union(v.literal("roll"), v.literal("buy"), v.literal("knight"), v.literal("roads"), v.literal("end"), v.literal("doneRoads")),
  }),
  v.object({ k: v.literal("discard"), res: counts }),
  v.object({ k: v.literal("bandit"), hex: v.number(), from: v.number() }),
  v.object({ k: v.literal("plenty"), a: v.number(), b: v.number() }),
  v.object({ k: v.literal("corner"), r: v.number() }),
  v.object({ k: v.literal("bank"), give: v.number(), get: v.number() }),
  v.object({ k: v.literal("offer"), to: v.number(), give: counts, get: counts }),
  v.object({ k: v.union(v.literal("accept"), v.literal("reject"), v.literal("withdraw")), id: v.number() }),
);

export async function play(ctx: MutationCtx, id: Id<"matches">, a: Action, as?: Id<"users">, seen?: number) {
  const { userId, match, seat } = await seated(ctx, id, { game: "hexhaven", as });
  const s = match.state as HexState;
  if (seen !== undefined && SEEN_CHECKED.has(a.k) && seen !== s.seq) throw new Error("That changed while you were looking. Try again.");
  const before = await load(ctx, match);
  await commit(ctx, match, before, step(before, seat, a), userId);
}

export const move = mutation({
  args: { id: v.id("matches"), action, seen: v.optional(v.number()), hands: v.optional(v.boolean()) },
  handler: async (ctx, { id, action, seen, hands }) => {
    const match = await ctx.db.get(id);
    if (!hands && match?.status === "active" && match.mode.startsWith("hexhaven:") && handsHidden(match.state as HexState))
      throw new Error("Catan just updated. Close this game and open it again.");
    await play(ctx, id, action as Action, undefined, seen);
  },
});

export const cards = query({
  args: { id: v.id("matches") },
  handler: async (ctx, { id }) => await mySecret<Held[]>(ctx, id, "hexhaven"),
});

export const hand = query({
  args: { id: v.id("matches") },
  handler: async (ctx, { id }) => {
    const userId = await getAuthUserId(ctx);
    const match = await ctx.db.get(id);
    if (userId === null || !match?.mode.startsWith("hexhaven:")) return null;
    const seat = seatOf(match, userId);
    if (seat < 0) return null;
    return (await readVault(ctx, id)).res?.[seat] ?? null;
  },
});
