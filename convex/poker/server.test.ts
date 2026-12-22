import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { setup, signedIn } from "../test.setup";
import type { PokerState } from "./engine";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-31T12:00:00Z"));
});
afterEach(() => vi.useRealTimers());

type T = ReturnType<typeof setup>;
type Player = Awaited<ReturnType<typeof signedIn>>;
type Mode = "poker:holdem" | "poker:omaha" | "poker:short" | "poker:draw";

const scheduled = (t: T) => t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
const pushes = async (t: T) =>
  (await scheduled(t))
    .filter((s) => s.name === "push:sendToUser" && s.state.kind === "pending")
    .map((s) => s.args[0] as { userId: Id<"users">; title: string; body: string; url: string });
const clearPushes = (t: T) =>
  t.run(async (ctx) => {
    for (const s of await ctx.db.system.query("_scheduled_functions").collect())
      if (s.name === "push:sendToUser" && s.state.kind === "pending") await ctx.scheduler.cancel(s._id);
  });
const get = (t: T, id: Id<"matches">) => t.run((ctx) => ctx.db.get(id));
const stateOf = async (t: T, id: Id<"matches">) => (await get(t, id))!.state as PokerState;

async function game(t: T, n = 2, mode: Mode = "poker:holdem", settings?: Record<string, number>) {
  const names = ["Shlok", "Chris", "Sam", "Alex"];
  const players: Player[] = [];
  for (let i = 0; i < n; i++) players.push(await signedIn(t, names[i]));
  const id = await players[0].as.mutation(api.matches.queue, { mode, settings });
  for (const p of players.slice(1)) await p.as.mutation(api.matches.queue, { mode });
  await players[0].as.mutation(api.matches.startGame, { id });
  const m = (await get(t, id))!;
  const seats = m.players.map((s) => players.find((p) => p.userId === s.userId)!);
  return { id, players, seats };
}

async function up(t: T, id: Id<"matches">, seats: Player[]) {
  const s = await stateOf(t, id);
  const p = seats[s.turn];
  return {
    s,
    p,
    move: (kind: "fold" | "check" | "call" | "raise" | "draw", extra: { to?: number; discard?: number[] } = {}) =>
      p.as.mutation(api.poker.move, { id, hand: s.hand, street: s.street, kind, ...extra }),
  };
}

describe("starting", () => {
  test("deals everyone in, posts the blinds and keeps the cards private", async () => {
    const t = setup();
    const { id, seats } = await game(t, 3);
    const m = (await get(t, id))!;
    expect(m.status).toBe("active");
    expect(m.players.map((p) => p.color)).toEqual(["red", "blue", "yellow"]);
    const s = m.state as PokerState;
    expect(s).toMatchObject({
      kind: "poker",
      variant: "holdem",
      limit: "nl",
      hand: 1,
      button: 0,
      sb: 10,
      bb: 20,
      bets: [0, 10, 20],
      turn: 0,
      board: [],
    });
    expect(m.turn).toBe(seats[0].userId);
    expect(JSON.stringify(s)).not.toMatch(/"[2-9TJQKA][shdc]"/);
    const rows = await t.run((ctx) =>
      ctx.db
        .query("secrets")
        .withIndex("by_match_user", (q) => q.eq("matchId", id))
        .collect(),
    );
    const dealt = new Map(rows.filter((r) => r.userId).map((r) => [r.userId!, (r.data as { cards: string[] }).cards]));
    const hands = [];
    for (const p of seats) {
      const got = await p.as.query(api.poker.cards, { id });
      expect(got).toEqual({ hand: 1, cards: dealt.get(p.userId) });
      expect(got!.cards).toHaveLength(2);
      hands.push(...got!.cards);
    }
    expect(new Set(hands).size).toBe(6);
    const outsider = await signedIn(t, "Lurker");
    expect(await outsider.as.query(api.poker.cards, { id })).toBeNull();
    expect(await t.query(api.poker.cards, { id })).toBeNull();
    expect((await pushes(t)).map((p) => [p.userId, p.title, p.body])).toEqual(
      expect.arrayContaining([
        [seats[0].userId, "Texas Hold'em is on", "You're first to act. 20 to call, 30 in the pot."],
        [
          seats[1].userId,
          "Texas Hold'em is on",
          `${await t.run(async (ctx) => (await ctx.db.get(seats[0].userId))!.name)} is first to act.`,
        ],
      ]),
    );
  });

  test("by default it plays on until one player has everything, and blinds multiply as set", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2, "poker:holdem", { blinds: 2, blindsBy: 1.5 });
    for (let i = 0; i < 12; i++) await (await up(t, id, seats)).move("fold");
    const m = (await get(t, id))!;
    expect(m.status).toBe("active");
    const s = m.state as PokerState;
    expect(s.hand).toBe(13);
    expect(s).toMatchObject({ sb: 115, bb: 230 });
  });

  test("settings: stack, pot limit and Omaha's four cards", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2, "poker:omaha", { stack: 2000 });
    const s = await stateOf(t, id);
    expect(s).toMatchObject({ variant: "omaha", limit: "pl", sb: 10, bb: 20 });
    expect(s.start).toEqual([2000, 2000]);
    expect((await seats[0].as.query(api.poker.cards, { id }))!.cards).toHaveLength(4);
  });

  test("settings: every betting limit", async () => {
    for (const [betting, limit] of [
      [0, "nl"],
      [1, "pl"],
      [2, "hpl"],
      [3, "2pl"],
    ] as const) {
      const t = setup();
      const { id } = await game(t, 2, "poker:holdem", { betting });
      expect(await stateOf(t, id)).toMatchObject({ limit });
    }
  });

  test("blinds start at 10/20 whatever the stacks", async () => {
    for (const stack of [500, 1000, 2000]) {
      const t = setup();
      const { id } = await game(t, 2, "poker:holdem", { stack });
      expect(await stateOf(t, id)).toMatchObject({ sb: 10, bb: 20 });
    }
  });

  test("a game whose blinds scaled with its stacks doesn't see them drop", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2, "poker:holdem", { stack: 2000 });
    await t.run(async (ctx) => {
      const m = (await ctx.db.get(id))!;
      await ctx.db.patch(id, { state: { ...(m.state as PokerState), sb: 20, bb: 40 } });
    });
    await (await up(t, id, seats)).move("fold");
    expect(await stateOf(t, id)).toMatchObject({ hand: 2, sb: 20, bb: 40 });
  });
});

describe("playing", () => {
  test("moves pass the action on and push whoever's next", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2);
    await clearPushes(t);
    let u = await up(t, id, seats);
    await expect(seats[1].as.mutation(api.poker.move, { id, hand: 1, street: 0, kind: "check" })).rejects.toThrow("not your turn");
    await u.move("raise", { to: 60 });
    expect((await pushes(t)).map((p) => [p.userId, p.title, p.body])).toEqual([
      [
        seats[1].userId,
        `${await t.run(async (ctx) => (await ctx.db.get(seats[0].userId))!.name)} raised to 60`,
        "40 to call, 80 in the pot.",
      ],
    ]);
    u = await up(t, id, seats);
    await u.move("call");
    const s = await stateOf(t, id);
    expect(s.street).toBe(1);
    expect(s.board).toHaveLength(3);
    u = await up(t, id, seats);
    await expect(u.p.as.mutation(api.poker.move, { id, hand: 1, street: 0, kind: "check" })).rejects.toThrow("moved on");
  });

  test("folding ends the hand and the next one is dealt straight away", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2);
    const u = await up(t, id, seats);
    await clearPushes(t);
    await u.move("fold");
    const s = await stateOf(t, id);
    expect(s.hand).toBe(2);
    expect(s.button).toBe(1);
    expect(s.last).toMatchObject({ hand: 1, showdown: false });
    expect(s.stacks.reduce((a, b) => a + b, 0) + s.bets.reduce((a, b) => a + b, 0)).toBe(2000);
    expect((await seats[1].as.query(api.poker.cards, { id }))!.hand).toBe(2);
    const next = seats[s.turn];
    expect((await pushes(t)).find((p) => p.userId === next.userId)?.title).toBe("Hand 2: your move");
  });

  test("a lined-up move plays itself when the action arrives", async () => {
    const t = setup();
    const { id, seats } = await game(t, 3);
    await seats[1].as.mutation(api.poker.plan, { id, hand: 1, street: 0, kind: "checkfold" });
    await seats[2].as.mutation(api.poker.plan, { id, hand: 1, street: 0, kind: "call", amount: 20 });
    expect(await seats[1].as.query(api.poker.myPlan, { id })).toMatchObject({ kind: "checkfold", hand: 1, street: 0 });
    await seats[0].as.mutation(api.poker.move, { id, hand: 1, street: 0, kind: "call" });
    const s = await stateOf(t, id);
    expect(s.folded).toEqual([false, true, false]);
    expect(s.street).toBe(1);
    expect(s.log.map((e) => [e.seat, e.kind])).toEqual([
      [1, "blind"],
      [2, "blind"],
      [0, "call"],
      [1, "fold"],
      [2, "check"],
    ]);
    expect(await seats[1].as.query(api.poker.myPlan, { id })).toBeNull();
  });

  test("a plan that no longer fits waits for the player instead", async () => {
    const t = setup();
    const { id, seats } = await game(t, 3);
    await seats[1].as.mutation(api.poker.plan, { id, hand: 1, street: 0, kind: "call", amount: 10 });
    await seats[0].as.mutation(api.poker.move, { id, hand: 1, street: 0, kind: "raise", to: 100 });
    const s = await stateOf(t, id);
    expect(s.turn).toBe(1);
    expect(await seats[1].as.query(api.poker.myPlan, { id })).toBeNull();
  });

  test("cancelling from a street that's over leaves the move lined up since", async () => {
    const t = setup();
    const { id, seats } = await game(t, 3);
    for (let i = 0; i < 2; i++) await (await up(t, id, seats)).move("call");
    await (await up(t, id, seats)).move("check");
    const s = await stateOf(t, id);
    expect(s.street).toBe(1);
    const waiting = seats[(s.turn + 1) % 3];
    await waiting.as.mutation(api.poker.plan, { id, hand: 1, street: 1, kind: "check" });
    await waiting.as.mutation(api.poker.plan, { id, hand: 1, street: 0 });
    expect(await waiting.as.query(api.poker.myPlan, { id })).toMatchObject({ kind: "check", street: 1 });
    await waiting.as.mutation(api.poker.plan, { id, hand: 1, street: 1 });
    expect(await waiting.as.query(api.poker.myPlan, { id })).toBeNull();
  });

  test("a lined-up move from a hand that's already over is dropped", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2);
    await (await up(t, id, seats)).move("fold");
    const s = await stateOf(t, id);
    expect(s.hand).toBe(2);
    const late = seats[s.turn];
    await late.as.mutation(api.poker.plan, { id, hand: 1, street: 0, kind: "checkfold" });
    const after = await stateOf(t, id);
    expect(after.turn).toBe(s.turn);
    expect(after.folded.every((f) => !f)).toBe(true);
    expect(await late.as.query(api.poker.myPlan, { id })).toBeNull();
  });

  test("when lined-up moves bring the action back round, the mover gets a push too", async () => {
    const t = setup();
    const { id, seats } = await game(t, 3);
    await seats[1].as.mutation(api.poker.plan, { id, hand: 1, street: 0, kind: "call", amount: 50 });
    await seats[2].as.mutation(api.poker.plan, { id, hand: 1, street: 0, kind: "call", amount: 50 });
    await clearPushes(t);
    await seats[0].as.mutation(api.poker.move, { id, hand: 1, street: 0, kind: "raise", to: 50 });
    const s = await stateOf(t, id);
    expect(s.street).toBe(1);
    expect((await pushes(t)).map((p) => p.userId)).toContain(seats[s.turn].userId);
  });

  test("five-card draw: swapping cards", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2, "poker:draw");
    let u = await up(t, id, seats);
    await u.move("call");
    u = await up(t, id, seats);
    await u.move("check");
    u = await up(t, id, seats);
    expect(u.s.street).toBe(1);
    const before = (await u.p.as.query(api.poker.cards, { id }))!.cards;
    await u.move("draw", { discard: [0, 1] });
    const after = (await u.p.as.query(api.poker.cards, { id }))!.cards;
    expect(after.slice(2)).toEqual(before.slice(2));
    expect(after.slice(0, 2)).not.toEqual(before.slice(0, 2));
    expect((await stateOf(t, id)).drew[u.s.turn]).toBe(2);
  });
});

describe("ending", () => {
  test("after the last hand, places by chips", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2, "poker:holdem", { hands: 5 });
    for (let i = 0; i < 5; i++) await (await up(t, id, seats)).move("fold");
    const m = (await get(t, id))!;
    expect(m.status).toBe("finished");
    expect(m.result!.reason).toBe("hands");
    const s = m.state as PokerState;
    expect(s.hand).toBe(5);
    const best = s.stacks[0] > s.stacks[1] ? 0 : 1;
    expect(m.result!.winners).toEqual([m.players[best].userId]);
    expect(m.ratingChanges).toHaveLength(2);
  });

  test("a hand that plays itself on the blinds after a bust keeps the hand before it for phones to show", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2);
    const s = await stateOf(t, id);
    const short = s.button;
    await t.run((ctx) =>
      ctx.db.patch(id, {
        state: { ...s, stacks: s.stacks.map((x, i) => (i === short ? 5 : x)), start: s.start.map((x, i) => (i === short ? 15 : x)) },
      }),
    );
    await seats[short].as.mutation(api.poker.move, { id, hand: 1, street: 0, kind: "fold" });
    const after = await stateOf(t, id);
    expect(after.hand).toBeGreaterThan(1);
    const hands = after.recent!.map((r) => r.hand);
    expect(hands[0]).toBe(1);
    expect(hands).toEqual(hands.map((_, i) => i + 1));
    expect(after.recent![1]).toMatchObject({ hand: 2, start: after.recent![0].start!.map((x, i) => x + after.recent![0].net[i]) });
    expect(after.recent![1].blinds![short]).toBe(5);
  });

  test("resigning in a three-way game folds you out and the rest play on", async () => {
    const t = setup();
    const { id, seats } = await game(t, 3);
    await seats[0].as.mutation(api.matches.resign, { id });
    let m = (await get(t, id))!;
    expect(m.status).toBe("active");
    let s = m.state as PokerState;
    expect(s.out).toEqual([{ seat: 0, hand: 1, reason: "resign", stack: 1000 }]);
    expect(s.turn).toBe(1);
    await seats[1].as.mutation(api.matches.resign, { id });
    m = (await get(t, id))!;
    expect(m.status).toBe("finished");
    expect(m.result!.reason).toBe("last_player");
    expect(m.result!.standings).toEqual([[seats[2].userId], [seats[1].userId], [seats[0].userId]]);
    s = m.state as PokerState;
    expect(s.stacks[2]).toBe(1010);
  });

  test("heads-up, a resignation ends it as a resignation", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2);
    await seats[1].as.mutation(api.matches.resign, { id });
    const m = (await get(t, id))!;
    expect(m.result).toMatchObject({ reason: "resign", winners: [seats[0].userId] });
  });

  test("three timeouts in a row take you off the table", async () => {
    const t = setup();
    const { id, seats } = await game(t, 3, "poker:holdem", { moveTime: 24 });
    const absent = seats[0];
    for (let i = 0; i < 40; i++) {
      const m = (await get(t, id))!;
      const s = m.state as PokerState;
      if (s.out.some((o) => o.seat === 0) || m.status !== "active") break;
      if (s.turn === 0) {
        for (let strikes = 0; strikes < 3; strikes++) await t.mutation(internal.matches.remind, { id, moveCount: m.moveCount, strikes });
      } else {
        const u = await up(t, id, seats);
        await u.move(s.current > s.bets[s.turn] ? "fold" : "check");
      }
    }
    const s = await stateOf(t, id);
    expect(s.out.map((o) => o.seat)).toEqual([0]);
    expect((await pushes(t)).some((p) => p.userId === absent.userId && p.title === "You've left the table")).toBe(true);
  });

  test("running out of time checks or folds for you", async () => {
    const t = setup();
    const { id } = await game(t, 2, "poker:holdem", { moveTime: 24 });
    const m = (await get(t, id))!;
    for (let strikes = 0; strikes < 3; strikes++) await t.mutation(internal.matches.remind, { id, moveCount: m.moveCount, strikes });
    const s = await stateOf(t, id);
    expect(s.hand).toBe(2);
    expect(s.last).toMatchObject({ hand: 1, showdown: false });
  });
});

describe("hidden information and stale taps", () => {
  test("a folded hand never shows, even when the others go to a showdown", async () => {
    const t = setup();
    const { id, seats } = await game(t, 3);
    const folded = (await seats[0].as.query(api.poker.cards, { id }))!;
    expect(folded.hand).toBe(1);
    const shown = [(await seats[1].as.query(api.poker.cards, { id }))!.cards, (await seats[2].as.query(api.poker.cards, { id }))!.cards];
    await seats[0].as.mutation(api.poker.move, { id, hand: 1, street: 0, kind: "fold" });
    for (let i = 0; i < 20 && (await stateOf(t, id)).hand === 1; i++) {
      const u = await up(t, id, seats);
      await u.move(u.s.current > u.s.bets[u.s.turn] ? "call" : "check");
    }
    const s = await stateOf(t, id);
    expect(s.hand).toBe(2);
    expect(s.last).toMatchObject({ hand: 1, showdown: true });
    expect(s.last!.shown).toEqual([null, shown[0], shown[1]]);
    expect(s.last!.names[0]).toBeNull();
    const everything = JSON.stringify((await get(t, id))!);
    for (const card of folded.cards) expect(everything).not.toContain(`"${card}"`);
  });

  test("a tap from the last hand is refused when the next is dealt on the same street", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2);
    await (await up(t, id, seats)).move("fold");
    const before = await stateOf(t, id);
    expect(before).toMatchObject({ hand: 2, street: 0 });
    const p = seats[before.turn];
    await expect(p.as.mutation(api.poker.move, { id, hand: 1, street: 0, kind: "fold" })).rejects.toThrow("The hand moved on.");
    await expect(p.as.mutation(api.poker.move, { id, hand: 1, street: 0, kind: "call" })).rejects.toThrow("The hand moved on.");
    expect(await stateOf(t, id)).toEqual(before);
  });

  test("a Call from before a raise is refused when the action comes back round on the same street", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2);
    const caller = seats[(await stateOf(t, id)).turn];
    const seen = (await get(t, id))!.moveCount;
    const call = (moveCount?: number) => caller.as.mutation(api.poker.move, { id, hand: 1, street: 0, moveCount, kind: "call" });
    await call(seen);
    await (await up(t, id, seats)).move("raise", { to: 200 });
    const raised = await stateOf(t, id);
    expect(raised).toMatchObject({ hand: 1, street: 0, current: 200 });
    expect(seats[raised.turn]).toBe(caller);
    await expect(call(seen)).rejects.toThrow("The hand moved on.");
    expect(await stateOf(t, id)).toEqual(raised);
    await call((await get(t, id))!.moveCount);
    expect((await stateOf(t, id)).street).toBe(1);
  });

  test("phones on the old build, which don't say which move they saw, can still call", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2);
    await (await up(t, id, seats)).move("call");
    expect((await stateOf(t, id)).log.at(-1)).toMatchObject({ kind: "call" });
  });

  test("a move lined up before my last one can't fold me to a raise I haven't answered, on my turn or off it", async () => {
    const t = setup();
    const { id, seats } = await game(t, 3);
    const [a, b, c] = seats;
    const lineUp = (seen: number) => a.as.mutation(api.poker.plan, { id, hand: 1, street: 0, seen, kind: "checkfold" });
    const beforeMyCall = (await stateOf(t, id)).log.length;
    await (await up(t, id, seats)).move("call");
    await expect(lineUp(beforeMyCall)).rejects.toThrow("The hand moved on.");
    expect(await a.as.query(api.poker.myPlan, { id })).toBeNull();
    const sinceMyCall = (await stateOf(t, id)).log.length;
    await b.as.mutation(api.poker.move, { id, hand: 1, street: 0, kind: "raise", to: 100 });
    await c.as.mutation(api.poker.move, { id, hand: 1, street: 0, kind: "call" });
    const mine = await stateOf(t, id);
    expect(seats[mine.turn]).toBe(a);
    await expect(lineUp(beforeMyCall)).rejects.toThrow("The hand moved on.");
    expect(await stateOf(t, id)).toEqual(mine);
    await lineUp(sinceMyCall);
    expect((await stateOf(t, id)).folded[0]).toBe(true);
  });

  test("taking back a move that already played leaves the one lined up since", async () => {
    const t = setup();
    const { id, seats } = await game(t, 3);
    const [a, b] = seats;
    const beforeMyCall = (await stateOf(t, id)).log.length;
    await (await up(t, id, seats)).move("call");
    await b.as.mutation(api.poker.move, { id, hand: 1, street: 0, kind: "raise", to: 100 });
    const seen = (await stateOf(t, id)).log.length;
    await a.as.mutation(api.poker.plan, { id, hand: 1, street: 0, seen, kind: "call", amount: 100 });
    await expect(a.as.mutation(api.poker.plan, { id, hand: 1, street: 0, seen: beforeMyCall })).rejects.toThrow("The hand moved on.");
    expect(await a.as.query(api.poker.myPlan, { id })).toMatchObject({ kind: "call", amount: 100 });
  });
});
