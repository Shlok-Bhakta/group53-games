import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { setup, signedIn } from "../test.setup";
import {
  capturesAt,
  evalText,
  fensOf,
  isFreeCapture,
  isSacrifice,
  judge,
  parseSearch,
  reviewOf,
  terminalEval,
  whiteWin,
  type Eval,
  type Judged,
} from "./review";
import { openingKey, openingOf } from "./openings";
import { sha256Base64, STOCKFISH_WASM_SHA256 } from "./stockfish";
import { pgnOf } from "./pgn";
import { Chess } from "chess.js";

const FOOLS_MATE = ["f2f3", "e7e5", "g2g4", "d8h4"];

describe("reading Stockfish", () => {
  test("scores come back from white's side, whoever was to move", () => {
    const lines = [
      "info depth 1 seldepth 1 multipv 1 score cp 20 nodes 20 pv e2e4",
      "info depth 12 seldepth 18 multipv 1 score cp -45 upperbound nodes 9000 pv d2d4",
      "info depth 12 seldepth 18 multipv 1 score cp -38 nodes 9100 pv e7e5 g1f3 b8c6",
      "bestmove e7e5 ponder g1f3",
    ];
    expect(parseSearch(lines, false, 3)).toEqual({ ply: 3, cp: 38, best: "e7e5", pv: ["e7e5", "g1f3", "b8c6"] });
    expect(parseSearch(lines, true, 2)).toMatchObject({ cp: -38 });
  });

  test("the second line's score comes back too, from white's side", () => {
    const lines = [
      "info depth 14 seldepth 20 multipv 1 score cp 40 nodes 9000 pv e7e5 g1f3",
      "info depth 14 seldepth 20 multipv 2 score cp 110 nodes 9000 pv a7a5",
      "info depth 15 seldepth 20 multipv 1 score cp 42 nodes 19000 pv e7e5 g1f3 b8c6",
      "info depth 15 seldepth 20 multipv 2 score mate 4 nodes 19000 pv h7h5",
      "bestmove e7e5 ponder g1f3",
    ];
    expect(parseSearch(lines, false, 1)).toEqual({ ply: 1, cp: -42, best: "e7e5", pv: ["e7e5", "g1f3", "b8c6"], second: { mate: -4 } });
    expect(parseSearch(lines.slice(0, 2).concat("bestmove e7e5"), true, 0).second).toEqual({ cp: 110 });
  });

  test("mates keep their sign from white's side", () => {
    const lines = ["info depth 5 score mate 1 nodes 10 pv d8h4", "bestmove d8h4"];
    expect(parseSearch(lines, false, 3)).toEqual({ ply: 3, mate: -1, best: "d8h4", pv: ["d8h4"] });
  });

  test("checkmate and stalemate need no engine", () => {
    const fens = fensOf(FOOLS_MATE);
    expect(terminalEval(fens[4], 4)).toEqual({ ply: 4, end: "b" });
    expect(terminalEval(fens[3], 3)).toBeNull();
    expect(terminalEval("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1", 9)).toEqual({ ply: 9, end: "draw" });
  });

  test("evaluations read like a chess site's", () => {
    expect(evalText({ ply: 0, cp: 35 })).toBe("+0.3");
    expect(evalText({ ply: 0, cp: -120 })).toBe("−1.2");
    expect(evalText({ ply: 0, mate: -2 })).toBe("−M2");
    expect(evalText({ ply: 0, end: "w" })).toBe("1-0");
  });
});

describe("judging moves", () => {
  const evals: Eval[] = [
    { ply: 0, cp: 35, best: "e2e4" },
    { ply: 1, cp: -60, best: "e7e5" },
    { ply: 2, cp: -70, best: "b1c3" },
    { ply: 3, mate: -1, best: "d8h4" },
    { ply: 4, end: "b" },
  ];

  test("fool's mate: two white blunders, black finds the best move every time", () => {
    const r = reviewOf(FOOLS_MATE, evals);
    expect(r.moves.map((m) => m.verdict)).toEqual(["inaccuracy", "best", "blunder", "best"]);
    expect(r.moves[2]).toMatchObject({ bestSan: "Nc3", best: "b1c3" });
    expect(r.white.counts).toMatchObject({ blunder: 1, inaccuracy: 1, mistake: 0, best: 0 });
    expect(r.black.counts).toMatchObject({ blunder: 0, best: 2 });
    expect(r.black.accuracy).toBeGreaterThan(r.white.accuracy);
    expect(r.white.accuracy).toBeLessThan(60);
    expect(r.curve.at(-1)).toBe(0);
  });

  test("moves inside the opening book are book moves, whatever Stockfish says", () => {
    const r = reviewOf(FOOLS_MATE, evals, 2);
    expect(r.moves.map((m) => m.verdict)).toEqual(["book", "book", "blunder", "best"]);
    expect(r.white.counts.book).toBe(1);
    expect(reviewOf(FOOLS_MATE, evals, 4).moves[2].verdict, "a blunder is never hidden as book").toBe("blunder");
  });

  test("a half-done review judges only the moves it has both ends of", () => {
    const r = reviewOf(FOOLS_MATE, evals.slice(0, 2));
    expect(r.moves).toHaveLength(1);
    expect(r.curve).toEqual([whiteWin(evals[0]), whiteWin(evals[1]), null, null, null]);
  });

  const move = (m: Partial<Judged>): Judged => ({
    ply: 4,
    lan: "g1f3",
    fen: "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2",
    before: 55,
    after: 55,
    best: "g1f3",
    book: false,
    ...m,
  });

  test("the steps between best and blunder go by how much of the win the move gave away", () => {
    expect(judge(move({}))).toBe("best");
    expect(judge(move({ lan: "b1c3", after: 54 }))).toBe("excellent");
    expect(judge(move({ lan: "b1c3", after: 51 }))).toBe("good");
    expect(judge(move({ lan: "b1c3", after: 48 }))).toBe("inaccuracy");
    expect(judge(move({ lan: "b1c3", after: 40 }))).toBe("mistake");
    expect(judge(move({ lan: "b1c3", after: 30 }))).toBe("blunder");
  });

  test("the only legal move is forced", () => {
    expect(judge(move({ fen: "7k/8/8/8/8/8/6q1/7K w - - 0 1", lan: "h1g2", best: "h1g2" }))).toBe("forced");
  });

  test("a sound sacrifice is brilliant, but not when already winning big or when it's a fair trade", () => {
    const sicilian = "rnbqkbnr/pp1p1ppp/2p1p3/8/4P3/2N5/PPPP1PPP/R1BQKBNR w KQkq - 0 3";
    expect(isSacrifice(sicilian, "c3d5")).toBe(true);
    expect(isSacrifice(sicilian, "g1f3")).toBe(false);
    expect(isSacrifice("rnbqkbnr/ppp2ppp/8/3pp3/4P3/2N5/PPPP1PPP/R1BQKBNR w KQkq - 0 3", "c3d5")).toBe(false);
    expect(judge(move({ fen: sicilian, lan: "c3d5", best: "c3d5" }))).toBe("brilliant");
    expect(judge(move({ fen: sicilian, lan: "c3d5", best: "c3d5", before: 95, after: 95 }))).toBe("best");
    expect(judge(move({ fen: sicilian, lan: "c3d5", best: "c3d5", after: 40, before: 40 }))).toBe("best");
  });

  test("the best move is great when every other move loses a lot", () => {
    expect(judge(move({ second: 40 }))).toBe("great");
    expect(judge(move({ second: 50 }))).toBe("best");
    expect(judge(move({ second: 40, before: 95, after: 95 }))).toBe("best");
    const hungQueen = "rnb1kbnr/ppp1pppp/8/3q3Q/8/8/PPPP1PPP/RNB1KBNR b KQkq - 1 3";
    expect(isFreeCapture(hungQueen, "d5h5")).toBe(true);
    expect(
      judge(move({ fen: hungQueen, lan: "d5h5", best: "d5h5", second: 40, before: 89, after: 89 })),
      "taking a free queen is just best",
    ).toBe("best");
  });

  test("failing to punish a mistake is a miss", () => {
    expect(judge(move({ lan: "b1c3", before: 80, after: 50, previous: "blunder" }))).toBe("miss");
    expect(judge(move({ lan: "b1c3", before: 80, after: 50, previous: "good" }))).toBe("blunder");
    expect(judge(move({ lan: "b1c3", before: 80, after: 50, previous: "inaccuracy" }))).toBe("blunder");
    expect(judge(move({ lan: "b1c3", before: 50, after: 25, previous: "mistake" }))).toBe("blunder");
    expect(judge(move({ lan: "b1c3", before: 87, after: 16, previous: "blunder" })), "throwing the game away is still a blunder").toBe(
      "blunder",
    );
  });

  test("a second line from the engine shows up as a great move in the full review", () => {
    const withSecond: Eval[] = [
      { ply: 0, cp: 20, best: "f2f3", second: { cp: -400 } },
      { ply: 1, cp: 20, best: "e7e5" },
      { ply: 2, cp: 20, best: "g2g4" },
      { ply: 3, cp: 20, best: "d8h4" },
    ];
    expect(reviewOf(FOOLS_MATE, withSecond).moves[0].verdict).toBe("great");
  });

  test("winning chances stay between 0 and 100 and are even at 0.00", () => {
    expect(whiteWin({ ply: 0, cp: 0 })).toBe(50);
    expect(whiteWin({ ply: 0, cp: 5000 })).toBeLessThan(100);
    expect(whiteWin({ ply: 0, mate: 3 })).toBe(100);
    expect(whiteWin({ ply: 0, mate: -3 })).toBe(0);
  });
});

describe("openings", () => {
  test("the deepest named position names the game, and book runs while named positions come at most two plies apart", () => {
    const najdorf = "e2e4 c7c5 g1f3 d7d6 d2d4 c5d4 f3d4 g8f6 b1c3 a7a6 c1e3 e7e5 d4b3 h7h6 a2a3".split(" ");
    expect(openingOf(najdorf)).toEqual({
      book: 11,
      opening: {
        eco: "B90",
        name: "Sicilian Defense: Najdorf Variation, English Attack",
        key: "Sicilian_Defense_Najdorf_Variation_English_Attack",
        ply: 11,
      },
    });
  });

  test("transpositions find the same opening, and nothing is book off the map", () => {
    expect(openingOf(["g1f3", "d7d5", "d2d4"]).opening?.name).toBe(openingOf(["d2d4", "d7d5", "g1f3"]).opening?.name);
    const ruy = openingOf("e2e4 e7e5 g1f3 b8c6 f1b5 a7a6 a2a3 h7h6 h2h3".split(" "));
    expect(ruy).toMatchObject({ book: 6, opening: { name: "Ruy Lopez: Morphy Defense", eco: "C70" } });
    expect(openingOf("e2e4 d7d5 e4d5 d8d5 d1h5".split(" ")).book, "exd5 isn't named, but Qxd5 is").toBe(4);
    const retreats = openingOf("g1f3 g8f6 f3g1 f6g8 e2e4 e7e5 g1f3 b8c6 f1b5".split(" "));
    expect(retreats.book, "knights going home aren't book").toBe(2);
    expect(retreats.opening?.name).toBe("Ruy Lopez");
    expect(openingOf([])).toEqual({ book: 0, opening: null });
  });

  test("links use lichess's opening keys", () => {
    expect(openingKey("King's Gambit Accepted: Muzio Gambit, Wild Muzio Gambit")).toBe(
      "Kings_Gambit_Accepted_Muzio_Gambit_Wild_Muzio_Gambit",
    );
    expect(openingKey("Réti Opening")).toBe("Reti_Opening");
  });
});

describe("PGN", () => {
  const evals: Eval[] = [
    { ply: 0, cp: 35, best: "e2e4" },
    { ply: 1, cp: -60, best: "e7e5" },
    { ply: 2, cp: -70, best: "b1c3" },
    { ply: 3, mate: -1, best: "d8h4" },
    { ply: 4, end: "b" },
  ];
  const game = {
    white: 'Shlok "the goat"',
    black: "Chris",
    startedAt: Date.UTC(2026, 11, 9, 23, 0),
    sans: ["f3", "e5", "g4", "Qh4#"],
    site: "https://group53.shlokbhakta.dev/chess/abc",
    result: { winner: "b" as const, termination: "Checkmate" },
  };

  test("headers and moves any chess tool reads back", () => {
    const pgn = pgnOf(game);
    expect(pgn).toBe(
      [
        '[Event "Group 53 Classic"]',
        '[Site "https://group53.shlokbhakta.dev/chess/abc"]',
        '[Date "2026.12.09"]',
        '[Round "-"]',
        `[White "Shlok 'the goat'"]`,
        '[Black "Chris"]',
        '[Result "0-1"]',
        '[Termination "Checkmate"]',
        "",
        "1. f3 e5 2. g4 Qh4# 0-1",
        "",
      ].join("\n"),
    );
    const chess = new Chess();
    chess.loadPgn(pgn);
    expect(chess.isCheckmate()).toBe(true);
    expect(chess.getHeaders().White).toBe("Shlok 'the goat'");
  });

  test("with a review, every move carries Stockfish's eval and the mistakes their marks", () => {
    const pgn = pgnOf({ ...game, evals: new Map(evals.map((e) => [e.ply, e])), review: reviewOf(FOOLS_MATE, evals) });
    expect(pgn).toContain('[Annotator "Stockfish 18 lite, depth 16"]');
    const moves = pgn.split("\n\n")[1].trim().replaceAll("\n", " ");
    expect(moves).toBe(
      "1. f3 $6 {[%eval -0.60] Inaccuracy. e4 was best.} e5 {[%eval -0.70]} 2. g4 $4 {[%eval #-1] Blunder. Nc3 was best.} Qh4# 0-1",
    );
    expect(pgn.split("\n").every((l) => l.length <= 80)).toBe(true);
    const chess = new Chess();
    chess.loadPgn(pgn);
    expect(chess.history()).toEqual(game.sans);
  });

  test("an unfinished game ends in *", () => {
    expect(pgnOf({ ...game, sans: ["e4"], result: undefined })).toContain("1. e4 *");
  });
});

describe("captured pieces", () => {
  test("each side's haul and who's up, at any point in the game", () => {
    const game = ["e2e4", "d7d5", "e4d5", "d8d5", "b1c3", "d5a2", "a1a2"];
    expect(capturesAt(game, 3)).toEqual({ w: ["p"], b: [], balance: 1 });
    expect(capturesAt(game, 6)).toEqual({ w: ["p"], b: ["p", "p"], balance: -1 });
    expect(capturesAt(game, 7)).toEqual({ w: ["p", "q"], b: ["p", "p"], balance: 8 });
  });

  test("a promotion counts toward the lead, and taking the new queen takes it back", () => {
    const game = ["h2h4", "g7g5", "h4g5", "f7f6", "g5f6", "g8h6", "f6e7", "f8g7", "e7d8q", "e8d8"];
    expect(capturesAt(game, 9)).toEqual({ w: ["p", "p", "p", "q"], b: [], balance: 20 });
    expect(capturesAt(game, 10)).toEqual({ w: ["p", "p", "p", "q"], b: ["q"], balance: 11 });
  });
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-10T12:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

type T = ReturnType<typeof setup>;

async function classicGame(t: T) {
  const white = await signedIn(t, "Shlok");
  const black = await signedIn(t, "Chris");
  const id = await t.run((ctx) =>
    ctx.db.insert("matches", {
      mode: "chess:classic",
      status: "active",
      players: [
        { userId: white.userId, color: "w" },
        { userId: black.userId, color: "b" },
      ],
      createdBy: white.userId,
      invited: [],
      startedAt: Date.now(),
      state: { kind: "classic", fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", moves: [] },
      turn: white.userId,
      moveCount: 0,
      lastActivityAt: Date.now(),
    }),
  );
  return { id, white, black };
}

async function play(t: T, g: Awaited<ReturnType<typeof classicGame>>, lans: string[]) {
  for (const [i, lan] of lans.entries())
    await (i % 2 ? g.black : g.white).as.mutation(api.chess.move, { id: g.id, from: lan.slice(0, 2), to: lan.slice(2, 4) });
}

const reviewRow = (t: T, id: Id<"matches">) =>
  t.run((ctx) =>
    ctx.db
      .query("chessReviews")
      .withIndex("by_match", (q) => q.eq("matchId", id))
      .unique(),
  );
const attemptOf = async (t: T, id: Id<"matches">) => (await reviewRow(t, id))!.startedAt;
const reviewJobs = (t: T) =>
  t.run(async (ctx) =>
    (await ctx.db.system.query("_scheduled_functions").collect()).filter((s) => s.name === "chess:runReview" && s.state.kind === "pending"),
  );

describe("the review on the server", () => {
  test("nobody sees or starts a review while the game is on", async () => {
    const t = setup();
    const g = await classicGame(t);
    await play(t, g, FOOLS_MATE.slice(0, 3));
    expect(await g.white.as.query(api.chess.review, { id: g.id })).toBeNull();
    await g.white.as.mutation(api.chess.requestReview, { id: g.id });
    expect(await reviewRow(t, g.id)).toBeNull();
    expect(await reviewJobs(t)).toEqual([]);
  });

  test("a finished game is reviewed ply by ply, and the review is live for both players", async () => {
    const t = setup();
    const g = await classicGame(t);
    await play(t, g, FOOLS_MATE);
    expect((await t.run((ctx) => ctx.db.get(g.id)))!.result).toMatchObject({ reason: "checkmate" });
    expect(await reviewRow(t, g.id)).toMatchObject({ status: "running", depth: 16 });
    expect(await reviewJobs(t)).toHaveLength(1);
    expect(await g.black.as.query(api.chess.review, { id: g.id })).toMatchObject({
      status: "running",
      depth: 16,
      evals: [],
      book: 1,
      opening: { name: "Barnes Opening: Fool's Mate" },
    });

    const attempt = await attemptOf(t, g.id);
    for (const e of [
      { ply: 0, cp: 35, best: "e2e4" },
      { ply: 1, cp: -60, best: "e7e5" },
      { ply: 2, cp: -70, best: "b1c3" },
      { ply: 3, mate: -1, best: "d8h4" },
    ])
      expect(await t.mutation(internal.chess.recordEval, { id: g.id, attempt, eval: e })).toBe(true);
    await t.mutation(internal.chess.recordEval, { id: g.id, attempt, eval: { ply: 1, cp: 999 } });
    await t.action(internal.chess.runReview, { id: g.id, attempt });

    const review = await g.white.as.query(api.chess.review, { id: g.id });
    expect(review?.status).toBe("done");
    expect(review?.evals.map((e) => e.ply)).toEqual([0, 1, 2, 3, 4]);
    expect(review?.evals[1].cp).toBe(-60);
    expect(review?.evals[4]).toMatchObject({ end: "b" });
    expect(await t.mutation(internal.chess.recordEval, { id: g.id, attempt, eval: { ply: 5, cp: 0 } })).toBe(false);
  });

  test("spectators get a live eval bar, the players never do, and the review reuses its evals", async () => {
    const t = setup();
    const g = await classicGame(t);
    const fan = await signedIn(t, "Aj");
    await play(t, g, ["e2e4", "e7e5"]);
    const watchJobs = () =>
      t.run(async (ctx) =>
        (await ctx.db.system.query("_scheduled_functions").collect()).filter(
          (s) => s.name === "chess:runWatchEvals" && s.state.kind === "pending",
        ),
      );

    expect(await g.white.as.query(api.chess.watchEvals, { id: g.id })).toBeNull();
    expect(await g.black.as.query(api.chess.watchEvals, { id: g.id })).toBeNull();
    expect(await fan.as.query(api.chess.watchEvals, { id: g.id })).toEqual([]);

    await g.white.as.mutation(api.chess.requestWatchEvals, { id: g.id });
    expect(await watchJobs()).toEqual([]);
    await fan.as.mutation(api.chess.requestWatchEvals, { id: g.id });
    await fan.as.mutation(api.chess.requestWatchEvals, { id: g.id });
    expect(await watchJobs()).toHaveLength(1);

    await t.mutation(internal.chess.recordWatchEval, { id: g.id, eval: { ply: 2, cp: 30, best: "g1f3", pv: ["g1f3", "b8c6"] } });
    expect(
      await t.mutation(internal.chess.recordWatchEval, { id: g.id, eval: { ply: 2, cp: 99 } }),
      "a job that reaches a position another job did stops there",
    ).toBe(false);
    expect(await fan.as.query(api.chess.watchEvals, { id: g.id })).toEqual([{ ply: 2, cp: 30 }]);
    await t.run(async (ctx) => {
      for (const job of await ctx.db.system.query("_scheduled_functions").collect())
        if (job.name === "chess:runWatchEvals") await ctx.scheduler.cancel(job._id);
    });
    await fan.as.mutation(api.chess.requestWatchEvals, { id: g.id });
    expect(await watchJobs(), "the newest position already has its eval").toEqual([]);

    await g.white.as.mutation(api.chess.move, { id: g.id, from: "g1", to: "f3" });
    await fan.as.mutation(api.chess.requestWatchEvals, { id: g.id });
    await g.black.as.mutation(api.chess.move, { id: g.id, from: "b8", to: "c6" });
    await fan.as.mutation(api.chess.requestWatchEvals, { id: g.id });
    await fan.as.mutation(api.chess.requestWatchEvals, { id: g.id });
    expect(
      (await watchJobs()).map((j) => j.args[0].ply),
      "a move landing mid-analysis gets its own job",
    ).toEqual([3, 4]);

    await g.black.as.mutation(api.matches.resign, { id: g.id });
    expect(await fan.as.query(api.chess.watchEvals, { id: g.id })).toBeNull();
    const work = await t.query(internal.chess.reviewWork, { id: g.id, attempt: await attemptOf(t, g.id) });
    expect(work?.done).toEqual([2]);
    expect((await fan.as.query(api.chess.review, { id: g.id }))?.evals).toEqual([{ ply: 2, cp: 30, best: "g1f3", pv: ["g1f3", "b8c6"] }]);
  });

  test("a resignation before any move has nothing to review", async () => {
    const t = setup();
    const g = await classicGame(t);
    await g.white.as.mutation(api.matches.resign, { id: g.id });
    expect((await t.run((ctx) => ctx.db.get(g.id)))!.status).toBe("finished");
    expect(await reviewRow(t, g.id)).toBeNull();
  });

  test("a resignation mid-game is reviewed too", async () => {
    const t = setup();
    const g = await classicGame(t);
    await play(t, g, ["e2e4", "e7e5"]);
    await g.black.as.mutation(api.matches.resign, { id: g.id });
    expect(await reviewRow(t, g.id)).toMatchObject({ status: "running" });
  });

  test("when Stockfish can't be fetched the review fails, and asking again restarts it", async () => {
    const t = setup();
    const g = await classicGame(t);
    await play(t, g, FOOLS_MATE);
    const fetched = vi.fn(async () => new Response("nope", { status: 503 }));
    vi.stubGlobal("fetch", fetched);
    await t.action(internal.chess.runReview, { id: g.id, attempt: await attemptOf(t, g.id) });
    expect(fetched).toHaveBeenCalledOnce();
    expect(await reviewRow(t, g.id)).toMatchObject({ status: "failed", error: "Stockfish download answered 503" });
    expect((await g.white.as.query(api.chess.review, { id: g.id }))?.status).toBe("failed");

    const before = (await reviewJobs(t)).length;
    await g.black.as.mutation(api.chess.requestReview, { id: g.id });
    const row = await reviewRow(t, g.id);
    expect(row?.status).toBe("running");
    expect(row?.error).toBeUndefined();
    expect(await reviewJobs(t)).toHaveLength(before + 1);
  });

  test("a download that doesn't match the pinned checksum is refused", async () => {
    const t = setup();
    const g = await classicGame(t);
    await play(t, g, FOOLS_MATE);
    vi.stubGlobal("fetch", async () => new Response(new Uint8Array([0, 97, 115, 109])));
    await t.action(internal.chess.runReview, { id: g.id, attempt: await attemptOf(t, g.id) });
    expect(await reviewRow(t, g.id)).toMatchObject({ status: "failed", error: "Stockfish download didn't match its checksum" });
  });

  test("a review that stalls is picked up again after two minutes, not before", async () => {
    const t = setup();
    const g = await classicGame(t);
    await play(t, g, FOOLS_MATE);
    const [lost] = await reviewJobs(t);
    await t.run((ctx) => ctx.scheduler.cancel(lost._id));
    const jobs = 0;
    await g.white.as.mutation(api.chess.requestReview, { id: g.id });
    expect(await reviewJobs(t)).toHaveLength(jobs);
    vi.advanceTimersByTime(60_000);
    const lostAttempt = await attemptOf(t, g.id);
    await t.mutation(internal.chess.recordEval, { id: g.id, attempt: lostAttempt, eval: { ply: 0, cp: 30 } });
    vi.advanceTimersByTime(90_000);
    await g.white.as.mutation(api.chess.requestReview, { id: g.id });
    expect(await reviewJobs(t)).toHaveLength(jobs);
    vi.advanceTimersByTime(31_000);
    await g.white.as.mutation(api.chess.requestReview, { id: g.id });
    expect(await reviewJobs(t)).toHaveLength(jobs + 1);

    expect(await t.mutation(internal.chess.recordEval, { id: g.id, attempt: lostAttempt, eval: { ply: 1, cp: 0 } })).toBe(false);
    await t.mutation(internal.chess.endReview, { id: g.id, attempt: lostAttempt, error: "late failure" });
    expect(await reviewRow(t, g.id)).toMatchObject({ status: "running" });
    expect(await attemptOf(t, g.id)).not.toBe(lostAttempt);
  });

  test("the checksum is the one Convex keeps for stored files", async () => {
    expect(await sha256Base64(new TextEncoder().encode("abc").buffer as ArrayBuffer)).toBe("ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0=");
    expect(STOCKFISH_WASM_SHA256).toMatch(/^[A-Za-z0-9+/]{43}=$/);
  });
});
