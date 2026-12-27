import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";
import { Chess } from "chess.js";
import {
  internalAction,
  internalMutation,
  internalQuery,
  query,
  type ActionCtx,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { mutation } from "./lib/refusals";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { finish } from "./matches";
import { MODES, REALTIME_COUNTDOWN_MS, settingsOf, type ModeKey } from "./modes";
import { notifyMatch } from "./notify";
import type { GameHooks } from "./games";
import { opponentsOf, playerWith, seated } from "./lib/seats";
import { displayName } from "./lib/people";
import { mySecret, readSecret, writeSecret } from "./lib/secrets";
import { passTurn, scheduleReminder, startPushes } from "./lib/turns";
import {
  TICK_MS,
  initialState as initialRtState,
  paceFromSettings,
  simulate,
  type Color,
  type Command,
  type State,
  type Variant,
} from "./chess/realtime";
import { COLORS4, SIZE as SIZE4, type Color4 } from "./chess/four/board";
import { initialFour, move4, retire4, type FourState } from "./chess/four/classic";
import { REVIEW_DEPTH, fensOf, terminalEval, withHistory, type Eval } from "./chess/review";
import { evalFields, planFields } from "./chess/schema";
import { attempt, checkedPlan, planAt, preparedReply, type Plan, type Side } from "./chess/plan";
import { STOCKFISH_WASM_SHA256, STOCKFISH_WASM_URL, sha256Base64, startEngine, type Engine } from "./chess/stockfish";
import { openingOf } from "./chess/openings";

export type ClassicState = {
  kind: "classic";
  fen: string;
  moves: { san: string; lan: string; at: number; planned?: boolean }[];
};

export type RealtimeState = {
  kind: "realtime";
  ready: Id<"users">[];
  startAt: number | null;
  commands?: Command[];
};

export type { FourState } from "./chess/four/classic";

export function initialState(mode: ModeKey): ClassicState | RealtimeState | FourState {
  if (MODES[mode].kind === "realtime") return { kind: "realtime", ready: [], startAt: null };
  if (mode === "chess:four") return initialFour();
  return { kind: "classic", fen: new Chess().fen(), moves: [] };
}

export const seatColors = (mode: ModeKey): readonly string[] => (MODES[mode].board === "four" ? COLORS4 : ["w", "b"]);
export const variantOf = (mode: string): Variant => (MODES[mode as ModeKey]?.board === "four" ? "four" : "two");
const REALTIME_MODES: ModeKey[] = ["chess:realtime", "chess:realtime4"];
const isRealtime = (mode: string) => REALTIME_MODES.includes(mode as ModeKey);

const colorOf = (match: Doc<"matches">, userId: Id<"users">) => match.players.find((p) => p.userId === userId)?.color as Color | undefined;
const COLOR_NAMES: Record<string, string> = { w: "white", b: "black", red: "red", blue: "blue", yellow: "yellow", green: "green" };

const paceOfMatch = (match: Doc<"matches">) => paceFromSettings(settingsOf(match.mode, match.settings));

export const chessHooks: GameHooks = {
  seats: (mode) => seatColors(mode),
  start: async (ctx, match) => {
    const state = initialState(match.mode as ModeKey);
    await ctx.db.patch(match._id, { state });
    await onStart(ctx, { ...match, state });
  },
  resign: async (ctx, match, userId) => {
    if (match.mode === "chess:four") return await retireFour(ctx, match, userId, "resign");
    if (match.mode === "chess:realtime4") {
      if (!(await resignRealtime4(ctx, match, userId))) await ctx.db.patch(match._id, { status: "cancelled", lastActivityAt: Date.now() });
      return;
    }
    await finish(ctx, match, { winners: opponentsOf(match, userId), draw: false, reason: "resign" });
  },
  timeout: async (ctx, match, userId) => {
    if (match.mode === "chess:four") return await retireFour(ctx, match, userId, "timeout");
    await finish(ctx, match, { winners: opponentsOf(match, userId), draw: false, reason: "timeout" });
  },
  timeoutWarning: "or you time out",
  finished: async (ctx, match) => {
    if (match.mode === "chess:classic" && (match.state as ClassicState).moves.length > 0) await startReview(ctx, match);
  },
  unstarted: (match) => isRealtime(match.mode) && (match.state as RealtimeState | null)?.startAt === null,
};

export async function onStart(ctx: MutationCtx, match: Doc<"matches">) {
  if (match.mode === "chess:classic") {
    const white = playerWith(match, "w");
    await ctx.db.patch(match._id, { turn: white });
    const black = await displayName(ctx, playerWith(match, "b"));
    await startPushes(ctx, match, (p) => (p.userId === white ? { title: "You're white", body: `Your move against ${black}.` } : null));
    await scheduleReminder(ctx, match._id, 0);
  }
  if (match.mode === "chess:four") {
    const red = playerWith(match, "red");
    await ctx.db.patch(match._id, { turn: red });
    await startPushes(ctx, match, (p) =>
      p.userId === red
        ? { title: "You're red. Your move", body: "4-player chess is on and red goes first." }
        : { title: `You're ${COLOR_NAMES[p.color!]}`, body: "4-player chess is on. Red goes first, then clockwise." },
    );
    await scheduleReminder(ctx, match._id, 0);
  }
}

export const move = mutation({
  args: { id: v.id("matches"), from: v.string(), to: v.string(), promotion: v.optional(v.string()) },
  handler: async (ctx, { id, from, to, promotion }) => {
    const { userId, match, color } = await seated(ctx, id, { game: "chess", modes: ["chess:classic"] });
    const state = match.state as ClassicState;
    const chess = withHistory(
      state.fen,
      state.moves.map((m) => m.lan),
    );
    if (chess.turn() !== color) throw new Error("It's not your move.");
    const played = attempt(chess, `${from}${to}${promotion ?? ""}`);
    if (!played) throw new Error("That move isn't legal.");
    const now = Date.now();
    const moves = [...state.moves, { san: played.san, lan: played.lan, at: now }];
    const answers = await planAnswers(ctx, match, chess, moves);
    const by = answers.at(-1)?.by ?? userId;
    const next: ClassicState = { kind: "classic", fen: chess.fen(), moves: [...moves, ...answers.map((a) => a.move)] };
    const turn = playerWith(match, chess.turn());
    const end = classicEnding(chess);
    if (end) {
      const moveCount = match.moveCount + 1 + answers.length;
      await ctx.db.patch(id, { state: next, moveCount, turn, drawOffer: undefined, lastActivityAt: now });
      const updated = { ...match, state: next, moveCount, turn };
      await finish(
        ctx,
        updated,
        end.draw ? { winners: [], draw: true, reason: end.reason } : { winners: [by], draw: false, reason: end.reason },
      );
      return;
    }
    const last = next.moves.at(-1)!;
    const title = `${await displayName(ctx, by)} played ${last.san}`;
    await passTurn(
      ctx,
      { ...match, moveCount: match.moveCount + answers.length },
      {
        state: next,
        turn,
        by,
        newDecision: true,
        patch: { drawOffer: undefined },
        push: {
          title: chess.inCheck() ? `${title}. Check!` : title,
          body: answers.length ? "They had it planned. Your move." : "Your move.",
        },
      },
    );
    await tellPlanners(ctx, match, next.moves, answers, turn);
  },
});

type PlannedAnswer = { by: Id<"users">; move: ClassicState["moves"][number] };

async function planAnswers(ctx: MutationCtx, match: Doc<"matches">, chess: Chess, moves: ClassicState["moves"]): Promise<PlannedAnswer[]> {
  const answers: PlannedAnswer[] = [];
  const lans = moves.map((m) => m.lan);
  while (!classicEnding(chess)) {
    const by = playerWith(match, chess.turn());
    const plan = await readSecret<Plan | null>(ctx, match._id, by, null);
    const lan = plan && preparedReply(plan, lans, chess.turn());
    const played = lan && attempt(chess, lan);
    if (!played) break;
    lans.push(played.lan);
    answers.push({ by, move: { san: played.san, lan: played.lan, at: Date.now(), planned: true } });
  }
  return answers;
}

async function tellPlanners(
  ctx: MutationCtx,
  match: Doc<"matches">,
  moves: ClassicState["moves"],
  answers: PlannedAnswer[],
  turn: Id<"users">,
) {
  for (const { userId } of match.players) {
    const mine = answers.filter((a) => a.by === userId).at(-1);
    if (!mine || userId === turn) continue;
    const answered = moves[moves.indexOf(mine.move) - 1];
    const opponent = await displayName(ctx, opponentsOf(match, userId)[0]);
    await notifyMatch(ctx, userId, match, {
      title: `${opponent} played ${answered.san}`,
      body: `Your plan answered with ${mine.move.san}.`,
    });
  }
}

export const plan = query({
  args: { id: v.id("matches") },
  handler: async (ctx, { id }) => {
    const kept = await mySecret<Plan>(ctx, id, "chess");
    const match = kept && (await ctx.db.get(id));
    if (!match || match.mode !== "chess:classic") return null;
    const me = colorOf(match, (await getAuthUserId(ctx))!) as Side;
    return planAt(kept, lansOf(match), me);
  },
});

export const savePlan = mutation({
  args: { id: v.id("matches"), plan: v.object(planFields) },
  handler: async (ctx, { id, plan }) => {
    const { userId, match, color } = await seated(ctx, id, { game: "chess", modes: ["chess:classic"] });
    const now = planAt(plan, lansOf(match), color as Side);
    await writeSecret(ctx, id, userId, checkedPlan(now, (match.state as ClassicState).fen, color as Side));
  },
});

export function classicEnding(chess: Chess): { draw: boolean; reason: string } | null {
  if (chess.isCheckmate()) return { draw: false, reason: "checkmate" };
  if (chess.isStalemate()) return { draw: true, reason: "stalemate" };
  if (chess.isInsufficientMaterial()) return { draw: true, reason: "insufficient" };
  if (chess.isThreefoldRepetition()) return { draw: true, reason: "repetition" };
  if (chess.isDrawByFiftyMoves()) return { draw: true, reason: "fifty" };
  return null;
}

export const fourMove = mutation({
  args: { id: v.id("matches"), fromX: v.number(), fromY: v.number(), toX: v.number(), toY: v.number() },
  handler: async (ctx, { id, fromX, fromY, toX, toY }) => {
    const { userId, match, color } = await seated(ctx, id, { game: "chess", modes: ["chess:four"] });
    const state = match.state as FourState;
    if (state.turn !== color) throw new Error("It's not your move.");
    const next = move4(state, [fromX, fromY], [toX, toY]);
    if (!next) throw new Error("That move isn't legal.");
    await applyFour(ctx, match, next, userId);
  },
});

async function applyFour(ctx: MutationCtx, match: Doc<"matches">, next: FourState, actor: Id<"users">) {
  const before = match.state as FourState;
  if (next.result) {
    const moveCount = match.moveCount + 1;
    await ctx.db.patch(match._id, { state: next, moveCount, turn: undefined, lastActivityAt: Date.now() });
    const standings = next.result.standings.map((g) => g.map((c) => playerWith(match, c)));
    await finish(
      ctx,
      { ...match, state: next, moveCount, turn: undefined },
      { winners: standings[0], draw: false, reason: next.result.reason, standings },
    );
    return;
  }
  const name = await displayName(ctx, actor);
  const lastMove = next.moves.length > before.moves.length ? next.moves.at(-1) : undefined;
  const retired = next.out.slice(before.out.length).find((o) => playerWith(match, o.color) === actor);
  const checked = lastMove?.checks.includes(next.turn!);
  await passTurn(ctx, match, {
    state: next,
    turn: playerWith(match, next.turn!),
    by: actor,
    push: {
      title: lastMove
        ? `${name} played ${lastMove.text}${checked ? ". You're in check!" : ""}`
        : `${name} ${retired?.reason === "timeout" ? "timed out" : "resigned"}`,
      body: "Your move in 4-player chess.",
    },
  });
  for (const o of next.out.slice(before.out.length)) {
    if (o.reason === "resign") continue;
    const why = o.reason === "checkmate" ? "You were checkmated" : o.reason === "stalemate" ? "You're stalemated: +20" : "You timed out";
    await notifyMatch(ctx, playerWith(match, o.color), match, { title: why, body: "Your army is grey now. Stick around to see who wins." });
  }
}

export async function retireFour(ctx: MutationCtx, match: Doc<"matches">, userId: Id<"users">, reason: "resign" | "timeout") {
  const color = colorOf(match, userId) as Color4 | undefined;
  if (!color) return;
  const state = match.state as FourState;
  const next = retire4(state, color, reason);
  if (next === state) return;
  await applyFour(ctx, match, next, userId);
}

export const MAX_LAG_TICKS = 20;
const FUTURE_SLACK_TICKS = 3;
const RT_TICK_MS = 500;
const SETTLED_MARGIN_TICKS = 2;

const honouredTick = (serverTick: number, clientTick: number) =>
  Math.min(serverTick + FUTURE_SLACK_TICKS, Math.max(serverTick - MAX_LAG_TICKS, Math.floor(clientTick)));

const tickAt = (state: RealtimeState, now: number) => Math.floor((now - state.startAt!) / TICK_MS);

export const ready = mutation({
  args: { id: v.id("matches") },
  handler: async (ctx, { id }) => {
    const { userId, match } = await seated(ctx, id, { game: "chess", modes: REALTIME_MODES });
    const state = match.state as RealtimeState;
    if (state.startAt !== null || state.ready.includes(userId)) return;
    const readyIds = [...state.ready, userId];
    const everyone = match.players.every((p) => readyIds.includes(p.userId));
    const startAt = everyone ? Date.now() + REALTIME_COUNTDOWN_MS : null;
    await ctx.db.patch(id, { state: { ...state, ready: readyIds, startAt }, lastActivityAt: Date.now() });
    if (startAt !== null) {
      await ctx.db.insert("rtSnapshots", { matchId: id, state: initialRtState(variantOf(match.mode), paceOfMatch(match)) });
      await ctx.scheduler.runAt(startAt + RT_TICK_MS, internal.chess.rtTick, { id });
    }
  },
});

export const rtMove = mutation({
  args: {
    id: v.id("matches"),
    pieceId: v.number(),
    toX: v.number(),
    toY: v.number(),
    kind: v.optional(v.union(v.literal("move"), v.literal("cancel"))),
    clientTick: v.number(),
  },
  handler: async (ctx, { id, pieceId, toX, toY, kind, clientTick }) => {
    const { match, color } = await seated(ctx, id, { game: "chess", modes: REALTIME_MODES });
    const state = match.state as RealtimeState;
    if (state.startAt === null) throw new Error("The game hasn't started yet.");
    const serverTick = tickAt(state, Date.now());
    if (serverTick < 0) throw new Error("Wait for the countdown.");
    const size = variantOf(match.mode) === "four" ? SIZE4 : 8;
    if (![pieceId, toX, toY].every(Number.isInteger) || toX < 0 || toX >= size || toY < 0 || toY >= size)
      throw new Error("That's not a square.");
    const tick = honouredTick(serverTick, clientTick);
    await ctx.db.insert("rtCommands", { matchId: id, tick, color: color!, pieceId, toX, toY, kind: kind ?? "move" });
    return tick;
  },
});

async function commandsFrom(ctx: QueryCtx, id: Id<"matches">, fromTick: number, beforeTick?: number): Promise<Command[]> {
  const rows = await ctx.db
    .query("rtCommands")
    .withIndex("by_match_tick", (q) =>
      beforeTick === undefined
        ? q.eq("matchId", id).gte("tick", fromTick)
        : q.eq("matchId", id).gte("tick", fromTick).lt("tick", beforeTick),
    )
    .collect();
  return rows.map(({ tick, color, pieceId, toX, toY, kind }) => ({ tick, color: color as Color, pieceId, toX, toY, kind }));
}

export async function resignRealtime4(ctx: MutationCtx, match: Doc<"matches">, userId: Id<"users">) {
  const state = match.state as RealtimeState;
  const color = colorOf(match, userId);
  if (!color || state.startAt === null) return false;
  const tick = Math.max(0, tickAt(state, Date.now()));
  await ctx.db.insert("rtCommands", { matchId: match._id, tick, color, pieceId: -1, toX: 0, toY: 0, kind: "resign" });
  return true;
}

export const rtState = query({
  args: { id: v.id("matches") },
  handler: async (ctx, { id }) => {
    if ((await getAuthUserId(ctx)) === null) return null;
    const match = await ctx.db.get(id);
    if (!match || !isRealtime(match.mode)) return null;
    const variant = variantOf(match.mode);
    const legacy = ((match.state as RealtimeState | null)?.commands ?? []) as Command[];
    if (legacy.length > 0) return { variant, snapshot: null, commands: legacy };
    const snap = await ctx.db
      .query("rtSnapshots")
      .withIndex("by_match", (q) => q.eq("matchId", id))
      .unique();
    const snapshot = (snap?.state as State | undefined) ?? null;
    return { variant, snapshot, commands: await commandsFrom(ctx, id, snapshot?.tick ?? 0) };
  },
});

export const rtTick = internalMutation({
  args: { id: v.id("matches") },
  handler: async (ctx, { id }) => {
    const match = await ctx.db.get(id);
    if (!match || match.status !== "active" || !isRealtime(match.mode)) return;
    const state = match.state as RealtimeState;
    if (state.startAt === null) return;
    const serverTick = tickAt(state, Date.now());
    const snap = await ctx.db
      .query("rtSnapshots")
      .withIndex("by_match", (q) => q.eq("matchId", id))
      .unique();
    const from = (snap?.state as State | undefined) ?? initialRtState(variantOf(match.mode), paceOfMatch(match));
    const settledTick = serverTick - MAX_LAG_TICKS - SETTLED_MARGIN_TICKS;
    const commands = settledTick > from.tick ? await commandsFrom(ctx, id, from.tick, settledTick) : [];
    const settled = settledTick > from.tick ? simulate(commands, settledTick, from) : from;
    if (snap) await ctx.db.patch(snap._id, { state: settled });
    else await ctx.db.insert("rtSnapshots", { matchId: id, state: settled });

    if (settled.result) {
      const { winner, reason, ranking } = settled.result;
      const base = winner ? { winners: [playerWith(match, winner)], draw: false, reason } : { winners: [], draw: true, reason };
      const standings = match.players.length > 2 ? { standings: ranking.map((g) => g.map((c) => playerWith(match, c))) } : {};
      const winners = !winner && standings.standings ? { winners: standings.standings[0] } : {};
      await finish(ctx, match, { ...base, ...standings, ...winners });
      return;
    }
    await ctx.scheduler.runAfter(RT_TICK_MS, internal.chess.rtTick, { id });
  },
});

const REVIEW_SLICE_MS = 40_000;
const REVIEW_STALE_MS = 2 * 60_000;

const reviewOfMatch = (ctx: QueryCtx, id: Id<"matches">) =>
  ctx.db
    .query("chessReviews")
    .withIndex("by_match", (q) => q.eq("matchId", id))
    .unique();

const evalsOf = (ctx: QueryCtx, id: Id<"matches">) =>
  ctx.db
    .query("chessEvals")
    .withIndex("by_match_ply", (q) => q.eq("matchId", id))
    .collect();

const reviewable = (match: Doc<"matches"> | null): match is Doc<"matches"> =>
  !!match && match.mode === "chess:classic" && match.status === "finished" && (match.state as ClassicState).moves.length > 0;

async function startReview(ctx: MutationCtx, match: Doc<"matches">) {
  const now = Date.now();
  const row = await reviewOfMatch(ctx, match._id);
  if (row?.status === "done") return;
  if (row?.status === "running") {
    const latest = await ctx.db
      .query("chessEvals")
      .withIndex("by_match_ply", (q) => q.eq("matchId", match._id))
      .order("desc")
      .first();
    if (now - Math.max(row.startedAt, latest?._creationTime ?? 0) < REVIEW_STALE_MS) return;
  }
  if (row) await ctx.db.patch(row._id, { status: "running", startedAt: now, error: undefined });
  else await ctx.db.insert("chessReviews", { matchId: match._id, status: "running", depth: REVIEW_DEPTH, startedAt: now });
  await ctx.scheduler.runAfter(0, internal.chess.runReview, { id: match._id, attempt: now });
}

const evalOf = ({ ply, cp, mate, best, pv, end, second }: Doc<"chessEvals">): Eval => ({ ply, cp, mate, best, pv, end, second });

const lansOf = (match: Doc<"matches">) => (match.state as ClassicState).moves.map((m) => m.lan);

export const review = query({
  args: { id: v.id("matches") },
  handler: async (ctx, { id }) => {
    if ((await getAuthUserId(ctx)) === null) return null;
    const match = await ctx.db.get(id);
    if (!reviewable(match)) return null;
    const row = await reviewOfMatch(ctx, id);
    if (!row) return null;
    const evals = (await evalsOf(ctx, id)).map(evalOf);
    return { status: row.status, depth: row.depth, evals, ...openingOf(lansOf(match)) };
  },
});

const watchable = (match: Doc<"matches"> | null): match is Doc<"matches"> =>
  !!match && match.mode === "chess:classic" && match.status === "active";

async function spectating(ctx: QueryCtx, id: Id<"matches">) {
  const userId = await getAuthUserId(ctx);
  const match = await ctx.db.get(id);
  if (userId === null || !watchable(match) || match.players.some((p) => p.userId === userId)) return null;
  return match;
}

export const watchEvals = query({
  args: { id: v.id("matches") },
  handler: async (ctx, { id }) => {
    if (!(await spectating(ctx, id))) return null;
    return (await evalsOf(ctx, id)).map(({ ply, cp, mate, end }): Eval => ({ ply, cp, mate, end }));
  },
});

export const requestWatchEvals = mutation({
  args: { id: v.id("matches") },
  handler: async (ctx, { id }) => {
    const match = await spectating(ctx, id);
    if (!match) return;
    const latest = (match.state as ClassicState).moves.length;
    const had = await ctx.db
      .query("chessEvals")
      .withIndex("by_match_ply", (q) => q.eq("matchId", id).eq("ply", latest))
      .first();
    if (had) return;
    const queued = (await ctx.db.system.query("_scheduled_functions").collect()).some(
      (job) =>
        job.name === "chess:runWatchEvals" &&
        (job.state.kind === "pending" || job.state.kind === "inProgress") &&
        (job.args[0] as { id?: string } | undefined)?.id === id &&
        (job.args[0] as { ply?: number } | undefined)?.ply === latest,
    );
    if (!queued) await ctx.scheduler.runAfter(0, internal.chess.runWatchEvals, { id, ply: latest });
  },
});

export const watchWork = internalQuery({
  args: { id: v.id("matches") },
  handler: async (ctx, { id }) => {
    const match = await ctx.db.get(id);
    if (!watchable(match)) return null;
    return { lans: lansOf(match), done: (await evalsOf(ctx, id)).map((e) => e.ply) };
  },
});

export const recordWatchEval = internalMutation({
  args: { id: v.id("matches"), eval: v.object(evalFields) },
  handler: async (ctx, { id, eval: e }) => {
    const match = await ctx.db.get(id);
    if (!match || match.mode !== "chess:classic" || match.status === "cancelled") return false;
    const had = await ctx.db
      .query("chessEvals")
      .withIndex("by_match_ply", (q) => q.eq("matchId", id).eq("ply", e.ply))
      .first();
    if (had) return false;
    await ctx.db.insert("chessEvals", { matchId: id, ...e });
    return true;
  },
});

export const runWatchEvals = internalAction({
  args: { id: v.id("matches"), ply: v.number() },
  handler: async (ctx, { id, ply }) => {
    const work = await ctx.runQuery(internal.chess.watchWork, { id });
    if (!work) return;
    const done = new Set(work.done);
    const todo = fensOf(work.lans)
      .map((fen, ply) => ({ fen, ply }))
      .filter(({ ply }) => !done.has(ply))
      .reverse();
    const finished = await evaluate(ctx, todo, REVIEW_DEPTH, (e) => ctx.runMutation(internal.chess.recordWatchEval, { id, eval: e }));
    if (finished === "more") await ctx.scheduler.runAfter(0, internal.chess.runWatchEvals, { id, ply });
  },
});

async function evaluate(
  ctx: ActionCtx,
  todo: { fen: string; ply: number }[],
  depth: number,
  record: (e: Eval) => Promise<boolean>,
): Promise<"done" | "stopped" | "more"> {
  const until = Date.now() + REVIEW_SLICE_MS;
  let engine: Engine | null = null;
  for (const { fen, ply } of todo) {
    const known = terminalEval(fen, ply);
    if (!known) engine ??= await startEngine(await stockfishWasm(ctx));
    const e = known ?? (await engine!.analyse(fen, ply, depth));
    if (!(await record(e))) return "stopped";
    if (Date.now() > until) return "more";
  }
  return "done";
}

export const requestReview = mutation({
  args: { id: v.id("matches") },
  handler: async (ctx, { id }) => {
    if ((await getAuthUserId(ctx)) === null) throw new Error("Sign in first.");
    const match = await ctx.db.get(id);
    if (reviewable(match)) await startReview(ctx, match);
  },
});

const current = (row: Doc<"chessReviews"> | null, attempt: number): row is Doc<"chessReviews"> =>
  row?.status === "running" && row.startedAt === attempt;

export const reviewWork = internalQuery({
  args: { id: v.id("matches"), attempt: v.number() },
  handler: async (ctx, { id, attempt }) => {
    const match = await ctx.db.get(id);
    const row = await reviewOfMatch(ctx, id);
    if (!reviewable(match) || !current(row, attempt)) return null;
    const done = (await evalsOf(ctx, id)).map((e) => e.ply);
    return { lans: lansOf(match), depth: row.depth, done };
  },
});

export const stockfishFile = internalQuery({
  args: {},
  handler: async (ctx) =>
    (
      await ctx.db.system
        .query("_storage")
        .filter((q) => q.eq(q.field("sha256"), STOCKFISH_WASM_SHA256))
        .first()
    )?._id ?? null,
});

export const recordEval = internalMutation({
  args: { id: v.id("matches"), attempt: v.number(), eval: v.object(evalFields) },
  handler: async (ctx, { id, attempt, eval: e }) => {
    if (!current(await reviewOfMatch(ctx, id), attempt)) return false;
    const had = await ctx.db
      .query("chessEvals")
      .withIndex("by_match_ply", (q) => q.eq("matchId", id).eq("ply", e.ply))
      .first();
    if (!had) await ctx.db.insert("chessEvals", { matchId: id, ...e });
    return true;
  },
});

export const endReview = internalMutation({
  args: { id: v.id("matches"), attempt: v.number(), error: v.optional(v.string()) },
  handler: async (ctx, { id, attempt, error }) => {
    const row = await reviewOfMatch(ctx, id);
    if (!current(row, attempt)) return;
    await ctx.db.patch(row._id, error ? { status: "failed", error } : { status: "done", finishedAt: Date.now() });
  },
});

async function stockfishWasm(ctx: ActionCtx): Promise<ArrayBuffer> {
  const kept = await ctx.runQuery(internal.chess.stockfishFile, {});
  const blob = kept && (await ctx.storage.get(kept));
  if (blob) return await blob.arrayBuffer();
  const response = await fetch(STOCKFISH_WASM_URL);
  if (!response.ok) throw new Error(`Stockfish download answered ${response.status}`);
  const bytes = await response.arrayBuffer();
  if ((await sha256Base64(bytes)) !== STOCKFISH_WASM_SHA256) throw new Error("Stockfish download didn't match its checksum");
  await ctx.storage.store(new Blob([bytes], { type: "application/wasm" }));
  return bytes;
}

export const runReview = internalAction({
  args: { id: v.id("matches"), attempt: v.number() },
  handler: async (ctx, { id, attempt }) => {
    const work = await ctx.runQuery(internal.chess.reviewWork, { id, attempt });
    if (!work) return;
    const done = new Set(work.done);
    const todo = fensOf(work.lans)
      .map((fen, ply) => ({ fen, ply }))
      .filter(({ ply }) => !done.has(ply));
    try {
      const finished = await evaluate(ctx, todo, work.depth, (e) => ctx.runMutation(internal.chess.recordEval, { id, attempt, eval: e }));
      if (finished === "more") await ctx.scheduler.runAfter(0, internal.chess.runReview, { id, attempt });
      else if (finished === "done") await ctx.runMutation(internal.chess.endReview, { id, attempt });
    } catch (error) {
      await ctx.runMutation(internal.chess.endReview, { id, attempt, error: error instanceof Error ? error.message : String(error) });
    }
  },
});

export const finalize = internalMutation({
  args: { id: v.id("matches") },
  handler: async () => {},
});
