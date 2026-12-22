import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";
import { internalMutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { mutation } from "./lib/refusals";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { finishBySeats } from "./matches";
import { MODES, settingsOf, type ModeKey } from "./modes";
import type { GameHooks } from "./games";
import { SEAT_COLORS, loadMatch, onTurn, requireUser, seatOf } from "./lib/seats";
import { displayName } from "./lib/people";
import { mySecret, readSecret, writeSecret } from "./lib/secrets";
import { draftsOf, myDraft, readDraft, writeDraft } from "./lib/drafts";
import { armTurn, passTurn, startPushes, type TurnTimer } from "./lib/turns";
import { isWord } from "./scrabble/dictionary";
import {
  bagLetters,
  evaluate,
  nextSeat,
  rackValue,
  rulesOf,
  shuffle,
  standings,
  type Move,
  type Placement,
  type ScrabbleState,
  type Tile,
} from "./scrabble/engine";

export type { ScrabbleState } from "./scrabble/engine";

type Bag = { bag: string[]; nextId: number };
type Hand = { rack: Tile[] };
type Draft = { placed: Placement[]; order: number[] };

const isLive = (match: Doc<"matches">) => MODES[match.mode as ModeKey]?.kind === "realtime";
const settings = (match: Doc<"matches">) => settingsOf(match.mode, match.settings);
const readBag = (ctx: QueryCtx, matchId: Id<"matches">) => readSecret<Bag>(ctx, matchId, undefined, { bag: [], nextId: 0 });
const readHand = (ctx: QueryCtx, matchId: Id<"matches">, userId: Id<"users">) => readSecret<Hand>(ctx, matchId, userId, { rack: [] });
const timerFor = (state: ScrabbleState): TurnTimer | null =>
  state.deadline !== null ? { at: state.deadline, fn: internal.scrabble.turnTimeout } : null;

function draw(bag: Bag, n: number): Tile[] {
  const letters = bag.bag.splice(0, Math.max(0, n));
  return letters.map((letter) => ({ id: bag.nextId++, letter }));
}

export const scrabbleHooks: GameHooks = {
  seats: (_mode, n) => SEAT_COLORS.slice(0, n),
  start: async (ctx, match) => {
    const s = settings(match);
    const rules = rulesOf(s);
    const bag: Bag = { bag: shuffle(bagLetters(s.bag)), nextId: 0 };
    const racks = match.players.map(() => draw(bag, rules.rack));
    for (const [i, p] of match.players.entries()) await writeSecret<Hand>(ctx, match._id, p.userId, { rack: racks[i] });
    await writeSecret(ctx, match._id, undefined, bag);
    const now = Date.now();
    const state: ScrabbleState = {
      kind: "scrabble",
      size: rules.size,
      tiles: [],
      scores: match.players.map(() => 0),
      racks: racks.map((r) => r.length),
      bag: bag.bag.length,
      turn: 0,
      round: 1,
      scoreless: 0,
      out: [],
      moves: [],
      deadline: isLive(match) ? now + s.turnTime * 1000 : null,
    };
    const first = match.players[0].userId;
    await ctx.db.patch(match._id, { state, turn: first, lastActivityAt: now });
    const name = await displayName(ctx, first);
    await startPushes(ctx, match, (p) =>
      p.userId === first
        ? { title: "You go first", body: "Put down a word through the centre star." }
        : { title: `${MODES[match.mode as ModeKey].name} Scrabble is on`, body: `${name} goes first. Plan your word while you wait.` },
    );
    await armTurn(ctx, match, timerFor(state));
  },
  resign: async (ctx, match, userId) => {
    const state = match.state as ScrabbleState;
    const seat = seatOf(match, userId);
    if (seat < 0 || state.out.includes(seat)) return;
    const bag = await readBag(ctx, match._id);
    const hand = await readHand(ctx, match._id, userId);
    bag.bag = shuffle([...bag.bag, ...hand.rack.map((t) => t.letter)]);
    await writeSecret(ctx, match._id, undefined, bag);
    await writeSecret<Hand>(ctx, match._id, userId, { rack: [] });
    const racks = state.racks.map((n, i) => (i === seat ? 0 : n));
    const next: ScrabbleState = { ...state, out: [...state.out, seat], racks, bag: bag.bag.length };
    const record: Move = { seat, kind: "resign", score: 0, at: Date.now() };
    if (state.scores.length - next.out.length < 2)
      return await endGame(ctx, match, { ...next, moves: [...state.moves, record] }, "last_player");
    if (state.turn === seat) return await advance(ctx, match, next, record, false);
    await ctx.db.patch(match._id, { state: { ...next, moves: [...state.moves, record] }, lastActivityAt: Date.now() });
  },
  timeout: async (ctx, match, userId) => {
    const state = match.state as ScrabbleState;
    const seat = seatOf(match, userId);
    if (state.turn !== seat) return;
    await advance(ctx, match, state, { seat, kind: "timeout", score: 0, at: Date.now() }, false);
  },
  timeoutWarning: "or we skip your turn",
};

export const turnTimeout = internalMutation({
  args: { id: v.id("matches"), moveCount: v.number() },
  handler: async (ctx, { id, moveCount }) => {
    const match = await ctx.db.get(id);
    if (!match || match.status !== "active" || match.moveCount !== moveCount) return;
    const state = match.state as ScrabbleState;
    await advance(ctx, match, state, { seat: state.turn, kind: "timeout", score: 0, at: Date.now() }, false);
  },
});

async function advance(ctx: MutationCtx, match: Doc<"matches">, state: ScrabbleState, record: Move, scored: boolean) {
  const s = settings(match);
  const active = state.scores.length - state.out.length;
  const scoreless = scored ? 0 : state.scoreless + 1;
  const moves = [...state.moves, record];
  const next = nextSeat(state, record.seat);
  const passedFirstSeat = next <= record.seat;
  const round = passedFirstSeat ? state.round + 1 : state.round;
  const base = { ...state, moves, scoreless };
  if (scoreless >= active * 2) return await endGame(ctx, match, base, "passes");
  if (s.rounds > 0 && round > s.rounds) return await endGame(ctx, match, base, "rounds");

  const now = Date.now();
  const updated: ScrabbleState = { ...base, turn: next, round, deadline: isLive(match) ? now + s.turnTime * 1000 : null };
  const mover = match.players[record.seat].userId;
  const who = await displayName(ctx, mover);
  const title =
    record.kind === "play"
      ? `${who} played ${record.words![0].word} for ${record.score}`
      : record.kind === "swap"
        ? `${who} swapped ${record.count} tile${record.count === 1 ? "" : "s"}`
        : record.kind === "resign"
          ? `${who} resigned`
          : record.kind === "timeout"
            ? `${who} ran out of time`
            : `${who} passed`;
  await passTurn(ctx, match, {
    state: updated,
    turn: match.players[next].userId,
    by: mover,
    push: { title, body: "Your move." },
    timer: timerFor(updated),
  });
}

async function endGame(ctx: MutationCtx, match: Doc<"matches">, state: ScrabbleState, reason: string, wentOut?: number) {
  const left = await Promise.all(
    match.players.map(async (p, i) => (state.out.includes(i) ? 0 : rackValue((await readHand(ctx, match._id, p.userId)).rack))),
  );
  const adjust = left.map((v) => -v);
  if (wentOut !== undefined) adjust[wentOut] = left.reduce((a, b) => a + b, 0);
  const final: ScrabbleState = { ...state, scores: state.scores.map((sc, i) => sc + adjust[i]), adjust, turn: -1, deadline: null };
  await ctx.db.patch(match._id, { state: final });
  await finishBySeats(ctx, { ...match, state: final }, standings(final), reason);
}

async function myTurn(ctx: MutationCtx, id: Id<"matches">, as?: Id<"users">) {
  const s = await onTurn(ctx, id, { game: "scrabble", as });
  return { ...s, state: s.match.state as ScrabbleState };
}

async function clearPlan(ctx: MutationCtx, matchId: Id<"matches">, userId: Id<"users">, keep: Tile[]) {
  const draft = await readDraft<Draft>(ctx, matchId, userId);
  if (!draft) return;
  const order = (draft.order ?? []).filter((id) => keep.some((t) => t.id === id));
  await writeDraft<Draft>(ctx, matchId, userId, { placed: [], order }, 0);
}

const placementArg = v.array(v.object({ id: v.number(), x: v.number(), y: v.number(), letter: v.optional(v.string()) }));

export const play = mutation({
  args: { id: v.id("matches"), tiles: placementArg },
  handler: async (ctx, { id, tiles }) => await playTiles(ctx, id, tiles),
});

export async function playTiles(ctx: MutationCtx, id: Id<"matches">, tiles: Placement[], as?: Id<"users">) {
  const { userId, match, seat, state } = await myTurn(ctx, id, as);
  const hand = await readHand(ctx, id, userId);
  const s = settings(match);
  const result = evaluate(state.tiles, tiles, hand.rack, rulesOf(s));
  if (!result.ok) throw new Error(result.error);
  const bad = result.words.filter((w) => !isWord(w.word, s.words === 1)).map((w) => w.word);
  if (bad.length) throw new Error(bad.length === 1 ? `${bad[0]} isn't in the dictionary.` : `Not in the dictionary: ${bad.join(", ")}.`);

  const turnNo = state.moves.length;
  const placed = tiles.map((t) => {
    const tile = hand.rack.find((r) => r.id === t.id)!;
    const blank = tile.letter === "?";
    return { x: t.x, y: t.y, letter: blank ? t.letter!.toUpperCase() : tile.letter, ...(blank ? { blank: true } : {}), seat, turn: turnNo };
  });
  const bag = await readBag(ctx, id);
  const kept = hand.rack.filter((t) => !tiles.some((p) => p.id === t.id));
  const rack = [...kept, ...draw(bag, tiles.length)];
  await writeSecret<Hand>(ctx, id, userId, { rack });
  await writeSecret(ctx, id, undefined, bag);
  await clearPlan(ctx, id, userId, rack);

  const next: ScrabbleState = {
    ...state,
    tiles: [...state.tiles, ...placed],
    scores: state.scores.map((s, i) => (i === seat ? s + result.score : s)),
    racks: state.racks.map((n, i) => (i === seat ? rack.length : n)),
    bag: bag.bag.length,
  };
  const record: Move = {
    seat,
    kind: "play",
    score: result.score,
    words: result.words.map(({ word, score }) => ({ word, score })),
    bingo: result.bingo || undefined,
    count: tiles.length,
    at: Date.now(),
  };
  if (rack.length === 0 && bag.bag.length === 0)
    await endGame(ctx, match, { ...next, moves: [...state.moves, record], scoreless: 0 }, "went_out", seat);
  else await advance(ctx, match, next, record, true);
  return result.score;
}

export const swap = mutation({
  args: { id: v.id("matches"), tileIds: v.array(v.number()) },
  handler: async (ctx, { id, tileIds }) => {
    const { userId, match, seat, state } = await myTurn(ctx, id);
    const hand = await readHand(ctx, id, userId);
    const ids = [...new Set(tileIds)].filter((t) => hand.rack.some((r) => r.id === t));
    if (ids.length === 0) throw new Error("Pick the tiles to swap.");
    const bag = await readBag(ctx, id);
    if (bag.bag.length < ids.length)
      throw new Error(bag.bag.length === 0 ? "The bag is empty." : `Only ${bag.bag.length} left in the bag.`);
    const out = hand.rack.filter((t) => ids.includes(t.id));
    const fresh = draw(bag, ids.length);
    bag.bag = shuffle([...bag.bag, ...out.map((t) => t.letter)]);
    const rack = [...hand.rack.filter((t) => !ids.includes(t.id)), ...fresh];
    await writeSecret<Hand>(ctx, id, userId, { rack });
    await writeSecret(ctx, id, undefined, bag);
    await clearPlan(ctx, id, userId, rack);
    await advance(
      ctx,
      match,
      { ...state, bag: bag.bag.length },
      { seat, kind: "swap", score: 0, count: ids.length, at: Date.now() },
      false,
    );
  },
});

export const pass = mutation({
  args: { id: v.id("matches") },
  handler: async (ctx, { id }) => {
    const { match, seat, state } = await myTurn(ctx, id);
    await advance(ctx, match, state, { seat, kind: "pass", score: 0, at: Date.now() }, false);
  },
});

export const rack = query({
  args: { id: v.id("matches") },
  handler: async (ctx, { id }) => (await mySecret<Hand>(ctx, id, "scrabble"))?.rack ?? null,
});

export const check = query({
  args: { words: v.array(v.string()), id: v.optional(v.id("matches")) },
  handler: async (ctx, { words, id }) => {
    if ((await getAuthUserId(ctx)) === null) return [];
    const match = id ? await ctx.db.get(id) : null;
    const wide = match?.mode.startsWith("scrabble:") === true && settings(match).words === 1;
    return words.slice(0, 30).filter((w) => !isWord(w, wide));
  },
});

export const saveDraft = mutation({
  args: {
    id: v.id("matches"),
    placed: v.array(v.object({ id: v.number(), x: v.number(), y: v.number(), letter: v.optional(v.string()) })),
    order: v.array(v.number()),
  },
  handler: async (ctx, { id, placed, order }) => {
    const userId = await requireUser(ctx);
    const match = await loadMatch(ctx, id);
    if (!match.mode.startsWith("scrabble:")) throw new Error("Wrong kind of game.");
    if (match.status !== "active" || seatOf(match, userId) < 0) return;
    const data: Draft = { placed: placed.slice(0, 21), order: order.slice(0, 21) };
    await writeDraft(ctx, id, userId, data, data.placed.length);
  },
});

export const draft = query({
  args: { id: v.id("matches") },
  handler: async (ctx, { id }) => await myDraft<Draft>(ctx, id),
});

export const planning = query({
  args: { id: v.id("matches") },
  handler: async (ctx, { id }) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return [];
    if (!(await ctx.db.get(id))?.mode.startsWith("scrabble:")) return [];
    return (await draftsOf(ctx, id))
      .filter((r) => r.userId !== userId && r.count > 0)
      .map((r) => ({
        userId: r.userId,
        count: r.count,
        at: r.at,
        cells: (r.data as Draft).placed.map((p) => [p.x, p.y] as [number, number]),
      }));
  },
});
