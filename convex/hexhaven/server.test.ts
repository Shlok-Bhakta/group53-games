import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { setup, signedIn } from "../test.setup";
import { REMIND_MS, load, store } from "../hexhaven";
import { geometryOf, noHand } from "./board";
import { actor, bankOf, roadSpots, standings, villageSpots, type Game, type HexState } from "./engine";
import { botMove, nextBotSeat } from "./bot";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-17T12:00:00Z"));
});
afterEach(() => vi.useRealTimers());

type T = ReturnType<typeof setup>;
type Player = Awaited<ReturnType<typeof signedIn>>;

const scheduled = (t: T) => t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
const pushes = async (t: T) =>
  (await scheduled(t))
    .filter((s) => s.name === "push:sendToUser" && s.state.kind === "pending")
    .map((s) => s.args[0] as { userId: Id<"users">; title: string; body: string });
const clearPushes = (t: T) =>
  t.run(async (ctx) => {
    for (const s of await ctx.db.system.query("_scheduled_functions").collect())
      if (s.name === "push:sendToUser" && s.state.kind === "pending") await ctx.scheduler.cancel(s._id);
  });
const get = (t: T, id: Id<"matches">) => t.run((ctx) => ctx.db.get(id));
const shared = async (t: T, id: Id<"matches">) => (await get(t, id))!.state as HexState;
const stateOf = async (t: T, id: Id<"matches">) => (await loadGame(t, id)).s;
const patchState = (t: T, id: Id<"matches">, f: (s: HexState) => void) =>
  t.run(async (ctx) => {
    const m = (await ctx.db.get(id))!;
    const { s } = await load(ctx, m);
    f(s);
    await store(ctx, m, s);
  });

async function game(t: T, n = 2, settings?: Record<string, number>) {
  const names = ["Shlok", "Chris", "Sam", "Alex", "Boiler", "Jump"];
  const players: Player[] = [];
  for (let i = 0; i < n; i++) players.push(await signedIn(t, names[i]));
  const id = await players[0].as.mutation(api.matches.queue, { mode: "hexhaven:classic", settings });
  for (const p of players.slice(1)) await p.as.mutation(api.matches.queue, { mode: "hexhaven:classic" });
  await players[0].as.mutation(api.matches.startGame, { id });
  const m = (await get(t, id))!;
  const seats = m.players.map((s) => players.find((p) => p.userId === s.userId)!);
  return { id, players, seats };
}

async function loadGame(t: T, id: Id<"matches">): Promise<Game> {
  return await t.run(async (ctx) => await load(ctx, (await ctx.db.get(id))!));
}

async function botsUntil(t: T, id: Id<"matches">, seats: Player[], done: (s: HexState) => boolean, cap = 4000) {
  for (let i = 0; i < cap; i++) {
    const m = (await get(t, id))!;
    if (m.status !== "active") return;
    const g = await loadGame(t, id);
    if (done(g.s)) return;
    const who = nextBotSeat(g.s, () => false)!;
    const a = botMove(g, who, Math.random)!;
    await seats[who].as.mutation(api.hexhaven.move, { id, hands: true, action: a as never });
  }
}

const spotOf = (s: HexState, seat: number) => villageSpots(s, seat, true)[0];

describe("a game of Catan", () => {
  test("starts in setup with the first player pushed, and the deck kept secret", async () => {
    const t = setup();
    const { id, seats } = await game(t, 3, { points: 12 });
    const m = (await get(t, id))!;
    const s = m.state as HexState;
    expect(m.status).toBe("active");
    expect(s.phase).toEqual({ k: "setup", i: 0, at: -1 });
    expect(s.rules.points).toBe(12);
    expect(m.turn).toBe(seats[0].userId);
    expect(JSON.stringify(s), "the deck order never goes in the public state").not.toContain("plenty");
    const deck = (await loadGame(t, id)).deck;
    expect(deck).toHaveLength(25);
    const p = (await pushes(t)).filter((x) => x.title === "Catan is on");
    expect(p.find((x) => x.userId === seats[0].userId)?.body).toBe("You place first.");
    expect(p.find((x) => x.userId === seats[1].userId)?.body).toMatch(/places first/);
  });

  test("setup snakes round, only the player up can place, and the next one hears it's theirs", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2);
    let s = await stateOf(t, id);
    await expect(seats[1].as.mutation(api.hexhaven.move, { id, hands: true, action: { k: "village", at: spotOf(s, 1) } })).rejects.toThrow(
      "not your turn",
    );
    await clearPushes(t);
    const v = spotOf(s, 0);
    await seats[0].as.mutation(api.hexhaven.move, { id, hands: true, action: { k: "village", at: v } });
    expect(await pushes(t), "placing the village alone passes nothing on").toEqual([]);
    await seats[0].as.mutation(api.hexhaven.move, { id, hands: true, action: { k: "road", at: geometryOf(s.layout).verts[v].edges[0] } });
    expect((await get(t, id))!.turn).toBe(seats[1].userId);
    expect(await pushes(t)).toEqual([expect.objectContaining({ userId: seats[1].userId, title: "Your turn to settle" })]);
    s = await stateOf(t, id);
    expect(actor(s)).toBe(1);
  });

  test("ending your turn tells the next player it's their move", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2);
    await botsUntil(t, id, seats, (s) => s.phase.k === "main");
    const up = (await stateOf(t, id)).current;
    await clearPushes(t);
    await seats[up].as.mutation(api.hexhaven.move, { id, hands: true, action: { k: "end" } });
    expect(await pushes(t)).toEqual([expect.objectContaining({ userId: seats[1 - up].userId, title: "Your move" })]);
  });

  test("bought cards are only in the buyer's secret, and the cards query returns only mine", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2);
    await botsUntil(t, id, seats, (s) => s.phase.k === "main");
    const s = await stateOf(t, id);
    const up = s.current;
    await patchState(t, id, (x) => (x.players[up].res = [0, 0, 1, 1, 1]));
    await seats[up].as.mutation(api.hexhaven.move, { id, hands: true, action: { k: "buy" }, seen: s.seq });
    const mine = await seats[up].as.query(api.hexhaven.cards, { id });
    const theirs = await seats[1 - up].as.query(api.hexhaven.cards, { id });
    expect(mine).toHaveLength(1);
    expect(theirs).toEqual([]);
    const after = await stateOf(t, id);
    expect(after.players[up].devs).toBe(1);
    expect(after.deckLeft).toBe(24);
    expect(JSON.stringify(after)).not.toContain(`"c":"${mine![0].c}"`);
  });

  test("a stale buy or bank trade is refused", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2);
    await botsUntil(t, id, seats, (s) => s.phase.k === "main");
    const s = await stateOf(t, id);
    const up = s.current;
    await patchState(t, id, (x) => (x.players[up].res = [8, 0, 2, 2, 2]));
    await seats[up].as.mutation(api.hexhaven.move, { id, hands: true, action: { k: "buy" }, seen: s.seq });
    await expect(seats[up].as.mutation(api.hexhaven.move, { id, hands: true, action: { k: "buy" }, seen: s.seq })).rejects.toThrow(
      "changed",
    );
    const now = await stateOf(t, id);
    await seats[up].as.mutation(api.hexhaven.move, { id, hands: true, action: { k: "bank", give: 0, get: 4 }, seen: now.seq });
    await expect(
      seats[up].as.mutation(api.hexhaven.move, { id, hands: true, action: { k: "bank", give: 0, get: 4 }, seen: now.seq }),
    ).rejects.toThrow("changed");
  });

  test("the same offer sent from two views at once goes out once", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2);
    await botsUntil(t, id, seats, (s) => s.phase.k === "main");
    const s = await stateOf(t, id);
    const up = s.current;
    await patchState(t, id, (x) => (x.players[up].res = [4, 0, 0, 0, 0]));
    const send = () =>
      seats[up].as.mutation(api.hexhaven.move, {
        id,
        hands: true,
        action: { k: "offer", to: 1 - up, give: [1, 0, 0, 0, 0], get: [0, 0, 0, 0, 1] },
        seen: s.seq,
      });
    await send();
    await expect(send()).rejects.toThrow("changed");
    expect((await stateOf(t, id)).offers).toHaveLength(1);
  });

  test("resigning with others left takes your hand, leaves your pieces earning nothing, and they play on above you", async () => {
    const t = setup();
    const { id, seats } = await game(t, 3);
    await botsUntil(t, id, seats, (s) => s.phase.k === "main");
    const up = (await stateOf(t, id)).current;
    await patchState(t, id, (x) => (x.players[up].res = [2, 0, 0, 0, 0]));
    const before = await stateOf(t, id);
    await seats[up].as.mutation(api.matches.resign, { id });
    const s = await stateOf(t, id);
    expect((await get(t, id))!.status).toBe("active");
    expect(s.players[up]).toMatchObject({ out: true, res: noHand() });
    expect(s.spots).toEqual(before.spots);
    expect(s.roads).toEqual(before.roads);
    expect(bankOf(s)[0]).toBe(bankOf(before)[0] + 2);
    expect(standings(await loadGame(t, id)).at(-1)).toEqual([up]);
  });

  test("a free-road tap seen before the free roads ended isn't charged as a paid road", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2);
    await botsUntil(t, id, seats, (s) => s.phase.k === "main");
    const up = (await stateOf(t, id)).current;
    await patchState(t, id, (x) => {
      x.phase = { k: "roads", left: 2, then: "main" };
      x.players[up].res = [1, 1, 0, 0, 0];
    });
    const s = await stateOf(t, id);
    const at = roadSpots(s, up)[0];
    await seats[up].as.mutation(api.hexhaven.move, { id, hands: true, action: { k: "doneRoads" }, seen: s.seq });
    await expect(seats[up].as.mutation(api.hexhaven.move, { id, hands: true, action: { k: "road", at }, seen: s.seq })).rejects.toThrow(
      "changed",
    );
    expect((await stateOf(t, id)).players[up].res).toEqual([1, 1, 0, 0, 0]);
  });

  test("a 7 pushes everyone who has to give cards back, and being robbed is pushed too", async () => {
    const t = setup();
    const { id, seats } = await game(t, 3);
    await botsUntil(t, id, seats, (s) => s.phase.k === "roll");
    const s = await stateOf(t, id);
    const up = s.current;
    const other = (up + 1) % 3;
    await patchState(t, id, (x) => {
      x.players.forEach((p) => (p.res = noHand()));
      x.players[other].res = [3, 3, 3, 0, 0];
    });
    await clearPushes(t);
    let rolled: HexState | null = null;
    for (let tries = 0; tries < 200 && !rolled; tries++) {
      await t.run(async (ctx) => {
        const m = (await ctx.db.get(id))!;
        const { s: x } = await load(ctx, m);
        x.players.forEach((p) => (p.res = noHand()));
        x.players[other].res = [3, 3, 3, 0, 0];
        await store(ctx, m, { ...x, phase: { k: "roll" }, dice: null });
      });
      await seats[up].as.mutation(api.hexhaven.move, { id, hands: true, action: { k: "roll" } });
      const after = await stateOf(t, id);
      if (after.phase.k === "discard") rolled = after;
      else await clearPushes(t);
    }
    expect(rolled!.phase).toEqual({ k: "discard", owe: [0, 1, 2].map((i) => (i === other ? 4 : 0)) });
    expect(await pushes(t)).toEqual([
      expect.objectContaining({ userId: seats[other].userId, title: expect.stringMatching(/rolled a 7/), body: "Give back 4 cards." }),
    ]);
    await seats[other].as.mutation(api.hexhaven.move, { id, hands: true, action: { k: "discard", res: [2, 2, 0, 0, 0] } });
    const b = await stateOf(t, id);
    expect(b.phase).toEqual({ k: "bandit", then: "main" });
    expect((await get(t, id))!.turn).toBe(seats[up].userId);
    const geo = geometryOf(b.layout);
    const hex = geo.hexes.findIndex((_, h) => h !== b.bandit && geo.hexVerts[h].some((v) => b.spots[v]?.seat === other));
    await clearPushes(t);
    await seats[up].as.mutation(api.hexhaven.move, { id, hands: true, action: { k: "bandit", hex, from: other } });
    expect(await pushes(t)).toEqual([expect.objectContaining({ userId: seats[other].userId, title: expect.stringMatching(/robbed you/) })]);
  });

  test("a trade offer pushes who it's to, and taking it pushes who made it", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2);
    await botsUntil(t, id, seats, (s) => s.phase.k === "main");
    const s = await stateOf(t, id);
    const up = s.current;
    const other = 1 - up;
    await patchState(t, id, (x) => {
      x.players[up].res = [1, 0, 0, 0, 0];
      x.players[other].res = [0, 0, 0, 0, 1];
    });
    await clearPushes(t);
    await seats[up].as.mutation(api.hexhaven.move, {
      id,
      hands: true,
      action: { k: "offer", to: other, give: [1, 0, 0, 0, 0], get: [0, 0, 0, 0, 1] },
    });
    expect(await pushes(t)).toEqual([
      expect.objectContaining({ userId: seats[other].userId, title: expect.stringMatching(/wants to trade/) }),
    ]);
    await clearPushes(t);
    const offer = (await stateOf(t, id)).offers[0];
    await seats[other].as.mutation(api.hexhaven.move, { id, hands: true, action: { k: "accept", id: offer.id } });
    expect(await pushes(t)).toEqual([
      expect.objectContaining({ userId: seats[up].userId, title: expect.stringMatching(/took your trade/) }),
    ]);
    const after = await stateOf(t, id);
    expect(after.players[up].res).toEqual([0, 0, 0, 0, 1]);
    expect(after.players[other].res).toEqual([1, 0, 0, 0, 0]);
  });

  test("an open offer everyone turns down goes, and its maker hears about it", async () => {
    const t = setup();
    const { id, seats } = await game(t, 3);
    await botsUntil(t, id, seats, (s) => s.phase.k === "main");
    const up = (await stateOf(t, id)).current;
    const others = [0, 1, 2].filter((i) => i !== up);
    await patchState(t, id, (x) => {
      x.players[up].res = [1, 0, 0, 0, 0];
    });
    await seats[up].as.mutation(api.hexhaven.move, {
      id,
      hands: true,
      action: { k: "offer", to: -1, give: [1, 0, 0, 0, 0], get: [0, 0, 0, 0, 1] },
    });
    const offer = (await stateOf(t, id)).offers[0];
    await clearPushes(t);
    await seats[others[0]].as.mutation(api.hexhaven.move, { id, hands: true, action: { k: "reject", id: offer.id } });
    expect(await pushes(t)).toEqual([]);
    expect((await stateOf(t, id)).offers[0].no).toEqual([others[0]]);
    await seats[others[1]].as.mutation(api.hexhaven.move, { id, hands: true, action: { k: "reject", id: offer.id } });
    expect(await pushes(t)).toEqual([expect.objectContaining({ userId: seats[up].userId, title: "Everyone turned your trade down" })]);
    expect((await stateOf(t, id)).offers).toEqual([]);
  });

  test("whoever it's waiting on is nudged every few hours, until they move", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2);
    await clearPushes(t);
    vi.advanceTimersByTime(REMIND_MS + 1000);
    await t.finishInProgressScheduledFunctions();
    expect(await pushes(t)).toEqual([expect.objectContaining({ userId: seats[0].userId, title: "Still your move" })]);
    const s = await stateOf(t, id);
    await seats[0].as.mutation(api.hexhaven.move, { id, hands: true, action: { k: "village", at: spotOf(s, 0) } });
    await seats[0].as.mutation(api.hexhaven.move, {
      id,
      hands: true,
      action: { k: "road", at: geometryOf(s.layout).verts[spotOf(s, 0)].edges[0] },
    });
    await clearPushes(t);
    await t.run((ctx) => ctx.runMutation(internal.hexhaven.remind, { id, moveCount: 0 }));
    expect(await pushes(t), "a nudge for a move already made fizzles").toEqual([]);
  });

  test("resigning in a two-player game ends it", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2);
    await seats[1].as.mutation(api.matches.resign, { id });
    const m = (await get(t, id))!;
    expect(m.status).toBe("finished");
    expect(m.result?.winners).toEqual([seats[0].userId]);
    expect(m.result?.reason).toBe("resign");
  });

  test("the link preview shows the board but never the cards", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2);
    await botsUntil(t, id, seats, (s) => s.phase.k === "main");
    const p = await t.query(internal.previews.match, { id });
    expect(p).toMatchObject({ mode: "hexhaven:classic", status: "active" });
    const hex = (p as unknown as { hexhaven: { hexes: unknown[]; points: number[] } }).hexhaven;
    expect(hex.hexes).toHaveLength(19);
    expect(hex.points).toEqual([2, 2]);
    expect(JSON.stringify(p)).not.toContain("plenty");
  });

  test("bots play a whole game through the server to the points", async () => {
    const t = setup();
    const { id, seats } = await game(t, 3, { points: 8 });
    await botsUntil(t, id, seats, () => false);
    const m = (await get(t, id))!;
    expect(m.status).toBe("finished");
    expect(m.result?.reason).toBe("points");
    expect(m.result?.standings?.flat()).toHaveLength(3);
    const s = m.state as HexState;
    expect(s.phase.k).toBe("over");
    expect(
      s.players.every((p) => typeof p.points === "number"),
      "everyone's hidden points are shown at the end",
    ).toBe(true);
    expect(
      s.players.every((p) => p.n === undefined),
      "everyone's hand is shown at the end",
    ).toBe(true);
    expect(s.bank).toBeUndefined();
  }, 180_000);
});

describe("hands", () => {
  test("are hidden by default: the state has only counts, and each player's own hand comes from the hand query", async () => {
    const t = setup();
    const { id, seats } = await game(t, 3);
    await botsUntil(t, id, seats, (s) => s.phase.k === "roll");
    const full = await stateOf(t, id);
    const pub = await shared(t, id);
    expect(pub.rules.open).toBe(false);
    expect(pub.players.map((p) => p.res)).toEqual([noHand(), noHand(), noHand()]);
    expect(pub.players.map((p) => p.n)).toEqual(full.players.map((p) => p.res.reduce((a, b) => a + b, 0)));
    expect(pub.bank).toEqual(bankOf(full));
    for (const [seat, p] of seats.entries()) expect(await p.as.query(api.hexhaven.hand, { id })).toEqual(full.players[seat].res);
    const stranger = await signedIn(t, "Lurker");
    expect(await stranger.as.query(api.hexhaven.hand, { id })).toBeNull();
  });

  test("a steal names the card only in the pushes, never in the shared log", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2);
    await botsUntil(t, id, seats, (s) => s.phase.k === "roll");
    const up = (await stateOf(t, id)).current;
    const other = 1 - up;
    const geo = geometryOf((await stateOf(t, id)).layout);
    await patchState(t, id, (x) => {
      x.players[other].res = [0, 0, 0, 0, 2];
      x.phase = { k: "bandit", then: "main" };
    });
    const b = await stateOf(t, id);
    const hex = geo.hexes.findIndex((_, h) => h !== b.bandit && geo.hexVerts[h].some((v) => b.spots[v]?.seat === other));
    await clearPushes(t);
    await seats[up].as.mutation(api.hexhaven.move, { id, hands: true, action: { k: "bandit", hex, from: other } });
    expect(await pushes(t)).toEqual([expect.objectContaining({ userId: seats[other].userId, body: "Their robber took your ore." })]);
    const steal = (await shared(t, id)).log.find((e) => e.t === "steal");
    expect(steal).toMatchObject({ seat: up, from: other, r: -1 });
    expect(await seats[up].as.query(api.hexhaven.hand, { id })).toEqual((await stateOf(t, id)).players[up].res);
    expect((await stateOf(t, id)).players[other].res).toEqual([0, 0, 0, 0, 1]);
  });

  test("a phone from before hidden hands can't move in a hidden game, so it can't end a turn it can't see", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2);
    await expect(
      seats[0].as.mutation(api.hexhaven.move, { id, action: { k: "village", at: spotOf(await stateOf(t, id), 0) } }),
    ).rejects.toThrow("open it again");
    const t2 = setup();
    const open = await game(t2, 2, { hands: 1 });
    await open.seats[0].as.mutation(api.hexhaven.move, {
      id: open.id,
      action: { k: "village", at: spotOf(await stateOf(t2, open.id), 0) },
    });
    expect((await stateOf(t2, open.id)).spots.filter(Boolean), "open games still take moves from older phones").toHaveLength(1);
  });

  test("open hands put everyone's cards in the state", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2, { hands: 1 });
    await botsUntil(t, id, seats, (s) => s.phase.k === "roll");
    const pub = await shared(t, id);
    expect(pub.rules.open).toBe(true);
    expect(pub.players.every((p) => p.n === undefined)).toBe(true);
    expect(pub.bank).toBeUndefined();
    expect(pub.players.map((p) => p.res)).toEqual((await stateOf(t, id)).players.map((p) => p.res));
    expect(await seats[0].as.query(api.hexhaven.hand, { id })).toBeNull();
  });

  test("a game started before hands could hide keeps its cards and hides them on the next move", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2);
    await botsUntil(t, id, seats, (s) => s.phase.k === "roll");
    const full = await stateOf(t, id);
    const deck = (await loadGame(t, id)).deck;
    const rules: Partial<HexState["rules"]> = { ...full.rules };
    delete rules.open;
    await t.run(async (ctx) => {
      await ctx.db.patch(id, { state: { ...full, rules } });
      const row = (await ctx.db
        .query("secrets")
        .withIndex("by_match_user", (q) => q.eq("matchId", id).eq("userId", undefined))
        .unique())!;
      await ctx.db.patch(row._id, { data: deck });
    });
    const up = full.current;
    await seats[up].as.mutation(api.hexhaven.move, { id, hands: true, action: { k: "roll" } });
    const pub = await shared(t, id);
    expect(pub.players.every((p) => p.n !== undefined && p.res.every((n) => n === 0))).toBe(true);
    const after = await stateOf(t, id);
    const gained = after.players.map((p, i) => p.res.map((n, r) => n - full.players[i].res[r]));
    expect(
      gained.flat().every((n) => n >= 0),
      "nobody's cards were lost",
    ).toBe(true);
    expect((await loadGame(t, id)).deck).toEqual(deck);
  });
});
