import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { FunctionArgs } from "convex/server";
import type { Course, Power } from "./engine";
import { bestShot } from "./bot";
import { genKey, roomOf } from "./build";
import { courseOf, worldOf } from "./holes";
import type { GOLF3D_MODES, GOLF_MODES } from "./modes";
import type { GolfState } from "./round";
import { advance, applyCmd, newWorld, pack, TPS, unpack, type Packed } from "./world";
import { matchPath, settingsOf } from "../modes";
import { setup, signedIn } from "../test.setup";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-10T12:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

type T = ReturnType<typeof setup>;
type Player = Awaited<ReturnType<typeof signedIn>>;

const get = (t: T, id: Id<"matches">) => t.run(async (ctx) => (await ctx.db.get(id))!);
const stateOf = async (t: T, id: Id<"matches">) => (await get(t, id)).state as GolfState;
const worldOfMatch = async (t: T, id: Id<"matches">) => {
  const st = await stateOf(t, id);
  return t.run(async (ctx) => (await ctx.db.get(st.worldId as Id<"golfWorlds">))!);
};
const courseOfHole = (t: T, id: Id<"matches">, n: number) =>
  t.run(
    async (ctx) =>
      (await ctx.db
        .query("golfCourses")
        .withIndex("by_match", (q) => q.eq("matchId", id).eq("n", n))
        .unique())!.course as Course,
  );
const pushes = (t: T) =>
  t.run(async (ctx) =>
    (await ctx.db.system.query("_scheduled_functions").collect())
      .filter((s) => s.name === "push:sendToUser")
      .map((s) => s.args[0] as { userId: Id<"users">; title: string; body: string }),
  );

async function game(
  t: T,
  n: number,
  mode: keyof typeof GOLF_MODES | keyof typeof GOLF3D_MODES,
  settings: Record<string, number>,
  build = true,
) {
  const names = ["Shlok", "Chris", "Sam", "Alex"];
  const players: Player[] = [];
  for (let i = 0; i < n; i++) players.push(await signedIn(t, names[i]));
  const id = await players[0].as.mutation(api.matches.queue, { mode, settings });
  for (const p of players.slice(1)) await p.as.mutation(api.matches.queue, { mode });
  await players[0].as.mutation(api.matches.startGame, { id });
  if (build) await t.action(internal.golf.build, { id });
  const m = await get(t, id);
  const seats = m.players.map((s) => players.find((p) => p.userId === s.userId)!);
  return { id, players, seats };
}

async function settle(t: T, id: Id<"matches">, seconds: number) {
  for (let i = 0; i < seconds * 2; i++) {
    vi.advanceTimersByTime(500);
    const w = await worldOfMatch(t, id);
    if (w.awake) await t.mutation(internal.golf.tick, { worldId: w._id });
  }
}

async function worldNow(t: T, id: Id<"matches">) {
  const w = await worldOfMatch(t, id);
  const c = await courseOfHole(t, id, w.hole!);
  const snap = await t.run(
    async (ctx) =>
      (await ctx.db
        .query("golfSnapshots")
        .withIndex("by_world", (q) => q.eq("worldId", w._id))
        .unique())!,
  );
  const cmds = await t.run((ctx) =>
    ctx.db
      .query("golfCommands")
      .withIndex("by_world_tick", (q) => q.eq("worldId", w._id))
      .collect(),
  );
  const s = unpack(snap.state as Packed);
  const now = Math.floor(((Date.now() - w.startAt) * TPS) / 1000);
  advance(
    s,
    worldOf(c),
    Math.max(s.tick, now) + 6,
    cmds
      .map((r) => ({ tick: r.tick, by: r.by, seq: r.seq, kind: r.kind, a: r.a, p: r.p, i: r.i, x: r.x, y: r.y }))
      .sort((a, b) => a.tick - b.tick || (a.by < b.by ? -1 : a.by > b.by ? 1 : 0) || a.seq - b.seq),
  );
  return { w, c, s };
}

async function playTurn(t: T, id: Id<"matches">, players: Player[]) {
  const m = await get(t, id);
  const p = players.find((x) => x.userId === m.turn)!;
  const { w, c, s } = await worldNow(t, id);
  const shot = bestShot(
    worldOf(c),
    JSON.parse(
      JSON.stringify({
        ...s,
        balls: s.balls.map(({ boxes: _b, gone: _g, mines: _m, strikes: _s, patches: _p, events: _e, ...rest }) => rest),
      }),
    ),
    p.userId,
    undefined,
    { angles: 16, powers: [0.2, 0.4, 0.6, 0.8, 1] },
  )!;
  const now = Math.floor(((Date.now() - w.startAt) * TPS) / 1000);
  await p.as.mutation(api.golf.act, {
    worldId: w._id,
    kind: "shot",
    clientTick: now,
    seq: Math.floor(Math.random() * 1e6),
    a: shot.a,
    p: shot.p,
  });
  const before = m.moveCount;
  for (let i = 0; i < 40; i++) {
    await settle(t, id, 1);
    const after = await get(t, id);
    if (after.moveCount !== before || after.status !== "active" || (after.state as GolfState).hole !== (m.state as GolfState).hole)
      return p;
  }
  throw new Error("The turn never passed.");
}

describe("a turn-based round", () => {
  test("builds the holes, puts everyone on the tee and gives the first turn", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2, "golf:turns", { course: 1, holes: 3 });
    const m = await get(t, id);
    const st = m.state as GolfState;
    expect(m.status).toBe("active");
    expect(st.total).toBe(3);
    expect(st.holes.map((h) => h?.name)).toEqual(["Hello", "Elbow", "Tilt"]);
    expect(st.hole).toBe(0);
    expect(m.turn).toBe(seats[0].userId);
    const { s } = await worldNow(t, id);
    expect(s.balls.map((b) => b.id).sort()).toEqual(seats.map((p) => p.userId).sort());
    expect(s.turn).toBe(seats[0].userId);
    expect((await pushes(t)).some((p) => p.userId === seats[0].userId && p.title === "Your shot")).toBe(true);
  });

  test("a game from before the kit plays out under the rules it started with", async () => {
    const t = setup();
    const { id } = await game(t, 2, "golf:turns", { course: 1, holes: 3 }, false);
    const { kit, ...before } = await stateOf(t, id);
    expect(kit).toBe(2);
    await t.run((ctx) => ctx.db.patch(id, { state: before }));
    await t.action(internal.golf.build, { id });
    const { s } = await worldNow(t, id);
    expect(s.rules).toMatchObject({ v: 2, cap: 6 });
    expect([s.rules?.kit, ...s.balls.map((b) => b.kit)]).toEqual([undefined, undefined, undefined]);
  });
  test("only the player on turn can shoot, and only once", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2, "golf:turns", { course: 1, holes: 3 });
    const w = await worldOfMatch(t, id);
    await expect(
      seats[1].as.mutation(api.golf.act, { worldId: w._id, kind: "shot", clientTick: 0, seq: 1, a: -1.5, p: 0.5 }),
    ).rejects.toThrow("not your turn");
    await expect(seats[0].as.mutation(api.golf.act, { worldId: w._id, kind: "reset", clientTick: 0, seq: 1 })).rejects.toThrow(
      "starting again",
    );
    await seats[0].as.mutation(api.golf.act, { worldId: w._id, kind: "shot", clientTick: 0, seq: 1, a: -Math.PI / 2, p: 0.15 });
    vi.advanceTimersByTime(3000);
    await seats[0].as.mutation(api.golf.act, { worldId: w._id, kind: "shot", clientTick: 0, seq: 2, a: -Math.PI / 2, p: 0.15 });
    const { s } = await worldNow(t, id);
    expect(s.balls.find((b) => b.id === seats[0].userId)!.strokes).toBe(1);
  });

  test("a turn still passes after the server loses a run of the world's clock, with nobody opening the game", async () => {
    vi.stubEnv("ALLOW_TEST_HELPERS", "1");
    const t = setup();
    const { id, seats } = await game(t, 2, "golf:turns", { course: 1, holes: 3 });
    const w = await worldOfMatch(t, id);
    await seats[0].as.mutation(api.golf.act, { worldId: w._id, kind: "shot", clientTick: 0, seq: 1, a: -Math.PI / 2, p: 0.15 });
    expect(await t.mutation(internal.testing.golfStall, {})).toBeGreaterThan(0);
    for (let s = 0; s < 45; s++) {
      vi.advanceTimersByTime(1000);
      await t.finishInProgressScheduledFunctions();
    }
    expect((await get(t, id)).turn).toBe(seats[1].userId);
  });

  test("only the watcher from the latest wake keeps watching, so shots don't pile them up", async () => {
    const t = setup();
    const { id } = await game(t, 2, "golf:turns", { course: 1, holes: 3 });
    const w = await worldOfMatch(t, id);
    await t.run((ctx) => ctx.db.patch(w._id, { awake: true, wokeAt: 2 }));
    const watchers = () =>
      t.run(async (ctx) => {
        const jobs = await ctx.db.system.query("_scheduled_functions").collect();
        return jobs.filter((job) => job.state.kind === "pending" && /golf(\.js)?:watch$/.test(job.name)).length;
      });
    const before = await watchers();
    await t.mutation(internal.golf.watch, { worldId: w._id, wokeAt: 1 });
    expect(await watchers()).toBe(before);
    await t.mutation(internal.golf.watch, { worldId: w._id, wokeAt: 2 });
    expect(await watchers()).toBe(before + 1);
  });

  test("plays three holes through to the end: scores on the card, fewest strokes wins", async () => {
    const t = setup();
    const { id, players } = await game(t, 2, "golf:turns", { course: 1, holes: 3 });
    for (let k = 0; k < 60; k++) {
      const m = await get(t, id);
      if (m.status !== "active") break;
      await playTurn(t, id, players);
    }
    const m = await get(t, id);
    expect(m.status).toBe("finished");
    expect(m.result!.reason).toBe("holes");
    const st = m.state as GolfState;
    expect(st.scores).toHaveLength(3);
    for (const row of st.scores) for (const x of row) expect(x).toBeGreaterThanOrEqual(1);
    const totals = [0, 1].map((s) => st.scores.reduce((a, r) => a + r[s]!, 0));
    const best = Math.min(...totals);
    expect(m.result!.standings![0].map((u) => m.players.findIndex((p) => p.userId === u)).every((s) => totals[s] === best)).toBe(true);
    expect(m.ratingChanges).toHaveLength(2);
  }, 120_000);

  test("whoever's farthest from the cup goes next", async () => {
    const t = setup();
    const { id, players, seats } = await game(t, 2, "golf:turns", { course: 1, holes: 3 });
    await playTurn(t, id, players);
    const m = await get(t, id);
    if ((m.state as GolfState).hole === 0) expect(m.turn).toBe(seats[1].userId);
  });

  test("with no limit (the default), nobody's shot is ever taken for them", async () => {
    const t = setup();
    const { id } = await game(t, 2, "golf:turns", { course: 1, holes: 3 });
    expect((await get(t, id)).turn).toBeTruthy();
    const timeouts = await t.run(async (ctx) =>
      (await ctx.db.system.query("_scheduled_functions").collect()).filter((s) => s.name === "golf:shotTimeout"),
    );
    expect(timeouts).toHaveLength(0);
  });

  test("the caddie never goes for a hole in one", () => {
    const c = courseOf("plains-1")!;
    const w = worldOf(c);
    const s = newWorld(c, { collide: true });
    applyCmd(s, c, { tick: 0, by: "me", seq: 0, kind: "join", i: 0, bag: [] });
    const opts = { angles: 24, powers: [0.15, 0.3, 0.45, 0.6, 0.8, 1] };
    expect(bestShot(w, pack(s), "me", undefined, opts)!.sunk).toBe(true);
    expect(bestShot(w, pack(s), "me", undefined, { ...opts, sinkWithin: 4 })!.sunk).toBe(false);
  }, 30_000);

  test("the caddie shoots for someone whose time runs out", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2, "golf:turns", { course: 1, holes: 3, shotTime: 60 });
    const m = await get(t, id);
    vi.advanceTimersByTime(60 * 60_000);
    await t.mutation(internal.golf.shotTimeout, { id, moveCount: m.moveCount });
    await t.action(internal.golf.caddie, { id, moveCount: m.moveCount, why: "timeout" });
    const { s } = await worldNow(t, id);
    expect(s.balls.find((b) => b.id === seats[0].userId)?.strokes ?? 1).toBe(1);
    expect((await stateOf(t, id)).idle[0]).toBe(1);
    expect((await pushes(t)).some((p) => p.title === "Your caddie took your shot")).toBe(true);
  });

  test("someone the caddie's playing for gets their shot taken at once, and the game keeps going", async () => {
    const t = setup();
    const { id, players, seats } = await game(t, 2, "golf:turns", { course: 1, holes: 3 });
    await t.run(async (ctx) => {
      const m = (await ctx.db.get(id))!;
      await ctx.db.patch(id, { state: { ...(m.state as GolfState), idle: [0, 3] } });
    });
    const w = await worldOfMatch(t, id);
    await seats[0].as.mutation(api.golf.act, { worldId: w._id, kind: "shot", clientTick: 0, seq: 1, a: -Math.PI / 2, p: 0.1 });
    vi.advanceTimersByTime(15_000);
    await t.mutation(internal.golf.tick, { worldId: w._id });
    expect((await get(t, id)).turn).toBe(seats[1].userId);
    expect((await pushes(t)).some((p) => p.userId === seats[1].userId && p.title === "Your shot")).toBe(false);
    await t.action(internal.golf.caddie, { id, moveCount: (await get(t, id)).moveCount, why: "away" });
    expect((await worldOfMatch(t, id)).awake).toBe(true);
    await settle(t, id, 20);
    const { s } = await worldNow(t, id);
    const caddied = s.balls.find((b) => b.id === seats[1].userId);
    expect(caddied ? caddied.strokes : 1).toBeGreaterThanOrEqual(1);
    const m = await get(t, id);
    expect(m.turn === seats[0].userId || (m.state as GolfState).hole > 0).toBe(true);
    void players;
  }, 60_000);

  test("the third shot in a row the caddie takes says it'll keep playing till you're back", async () => {
    const t = setup();
    const { id } = await game(t, 2, "golf:turns", { course: 1, holes: 3, shotTime: 60 });
    await t.run(async (ctx) => {
      const m = (await ctx.db.get(id))!;
      await ctx.db.patch(id, { state: { ...(m.state as GolfState), idle: [2, 0] } });
    });
    const m = await get(t, id);
    vi.advanceTimersByTime(60 * 60_000);
    await t.action(internal.golf.caddie, { id, moveCount: m.moveCount, why: "timeout" });
    expect((await stateOf(t, id)).idle[0]).toBe(3);
    expect((await pushes(t)).find((p) => p.title === "Your caddie took your shot")?.body).toMatch(/3 in a row/);
  });

  test("a hole plays back from its start to exactly where it is now", async () => {
    const t = setup();
    const { id, players, seats } = await game(t, 2, "golf:turns", { course: 1, holes: 3 });
    await playTurn(t, id, players);
    await playTurn(t, id, players);
    const { w, c, s } = await worldNow(t, id);
    const h = (await seats[0].as.query(api.golf.history, { key: w.key }))!;
    const back = unpack(h.start);
    expect(back.tick).toBe(0);
    expect(back.balls.every((b) => b.strokes === 0)).toBe(true);
    advance(back, worldOf(c), s.tick, h.cmds);
    expect(back.balls.map((b) => [b.id, b.x, b.y, b.strokes])).toEqual(s.balls.map((b) => [b.id, b.x, b.y, b.strokes]));
  }, 60_000);

  test("opening the game stands the caddie down", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2, "golf:turns", { course: 1, holes: 3 });
    await t.run(async (ctx) => {
      const m = (await ctx.db.get(id))!;
      await ctx.db.patch(id, { state: { ...(m.state as GolfState), idle: [0, 3] } });
    });
    await seats[1].as.mutation(api.golf.here, { id });
    expect((await stateOf(t, id)).idle).toEqual([0, 0]);
  });

  test("resigning takes your ball off and the other player wins", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2, "golf:turns", { course: 1, holes: 3 });
    await seats[0].as.mutation(api.matches.resign, { id });
    const m = await get(t, id);
    expect(m.status).toBe("finished");
    expect(m.result!.winners).toEqual([seats[1].userId]);
  });

  test("with three, a resignation hands the turn on and the rest play on", async () => {
    const t = setup();
    const { id, seats } = await game(t, 3, "golf:turns", { course: 1, holes: 3 });
    await seats[0].as.mutation(api.matches.resign, { id });
    const m = await get(t, id);
    expect(m.status).toBe("active");
    expect(m.turn).toBe(seats[1].userId);
    const { s } = await worldNow(t, id);
    expect(s.balls.map((b) => b.id)).not.toContain(seats[0].userId);
  });
});

describe("turn phases", () => {
  async function give(t: T, id: Id<"matches">, who: Id<"users">, bag: Power[]) {
    const w = await worldOfMatch(t, id);
    await t.run(async (ctx) => {
      const snap = (await ctx.db
        .query("golfSnapshots")
        .withIndex("by_world", (q) => q.eq("worldId", w._id))
        .unique())!;
      const s = unpack(snap.state as Packed);
      s.balls.find((b) => b.id === who)!.bag = bag;
      await ctx.db.patch(snap._id, { state: pack(s) });
    });
    return w;
  }
  const nowTick = (w: Doc<"golfWorlds">) => Math.floor(((Date.now() - w.startAt) * TPS) / 1000);

  test("holding an attack after the shot keeps the turn until End turn", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2, "golf:turns", { course: 1, holes: 3 });
    const w = await give(t, id, seats[0].userId, ["laser"]);
    expect((await worldNow(t, id)).s.rules?.v).toBe(2);
    await seats[0].as.mutation(api.golf.act, { worldId: w._id, kind: "shot", clientTick: nowTick(w), seq: 1, a: -Math.PI / 2, p: 0.1 });
    await settle(t, id, 12);
    expect((await get(t, id)).turn).toBe(seats[0].userId);
    expect((await stateOf(t, id)).graceAt).toBeGreaterThan(Date.now());
    await seats[0].as.mutation(api.golf.act, { worldId: w._id, kind: "end", clientTick: nowTick(w), seq: 2 });
    await settle(t, id, 4);
    expect((await get(t, id)).turn).toBe(seats[1].userId);
  }, 60_000);

  test("after a minute without End turn, the turn passes anyway", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2, "golf:turns", { course: 1, holes: 3 });
    const w = await give(t, id, seats[0].userId, ["shove"]);
    await seats[0].as.mutation(api.golf.act, { worldId: w._id, kind: "shot", clientTick: nowTick(w), seq: 1, a: -Math.PI / 2, p: 0.1 });
    await settle(t, id, 12);
    expect((await get(t, id)).turn).toBe(seats[0].userId);
    vi.advanceTimersByTime(60_000);
    await t.mutation(internal.golf.turnGrace, { id, worldId: w._id, turnTick: (await stateOf(t, id)).turnTick });
    expect((await get(t, id)).turn).toBe(seats[1].userId);
  }, 60_000);

  test("with nothing to use after the shot, the turn passes straight away", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2, "golf:turns", { course: 1, holes: 3 });
    const w = await give(t, id, seats[0].userId, ["rocket"]);
    await seats[0].as.mutation(api.golf.act, { worldId: w._id, kind: "shot", clientTick: nowTick(w), seq: 1, a: -Math.PI / 2, p: 0.1 });
    await settle(t, id, 12);
    expect((await get(t, id)).turn).toBe(seats[1].userId);
  }, 60_000);

  test("the Electromagnet works off your turn", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2, "golf:turns", { course: 1, holes: 3 });
    const w = await give(t, id, seats[1].userId, ["shield"]);
    await seats[1].as.mutation(api.golf.act, { worldId: w._id, kind: "use", clientTick: nowTick(w), seq: 1, i: 0 });
    await settle(t, id, 2);
    const b = (await worldNow(t, id)).s.balls.find((x) => x.id === seats[1].userId)!;
    expect(b.bag).toEqual([]);
    expect(b.shieldUntil).toBeGreaterThan(b.t);
    await expect(
      seats[1].as.mutation(api.golf.act, { worldId: w._id, kind: "shot", clientTick: nowTick(w), seq: 2, a: 0, p: 0.5 }),
    ).rejects.toThrow("not your turn");
  }, 60_000);
});

describe("a live round", () => {
  test("everyone can shoot at once, and the hole clock picks up whoever's left", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2, "golf:live", { course: 1, holes: 3, holeTime: 2 });
    const w = await worldOfMatch(t, id);
    expect((await get(t, id)).turn).toBeUndefined();
    for (const p of seats)
      await p.as.mutation(api.golf.act, { worldId: w._id, kind: "shot", clientTick: 0, seq: 1, a: Math.PI / 2, p: 0.1 });
    vi.advanceTimersByTime(2 * 60_000);
    await t.mutation(internal.golf.holeClock, { id, hole: 0 });
    await t.run((ctx) => ctx.db.patch(w._id, { awake: true }));
    await settle(t, id, 6);
    const st = await stateOf(t, id);
    expect(st.scores[0]).toHaveLength(2);
    expect(st.scores[0]).toEqual([st.holes[0]!.par + 4, st.holes[0]!.par + 4]);
    vi.advanceTimersByTime(6000);
    await t.mutation(internal.golf.nextHole, { id, hole: 1 });
    expect((await stateOf(t, id)).hole).toBe(1);
  });

  test("whoever's three or more behind starts the next hole marked for better draws", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2, "golf:live", { course: 1, holes: 3, holeTime: 2 });
    await t.run(async (ctx) => {
      const m = (await ctx.db.get(id))!;
      await ctx.db.patch(id, { state: { ...(m.state as GolfState), scores: [[2, 6]] } });
    });
    await t.mutation(internal.golf.nextHole, { id, hole: 1 });
    const { s } = await worldNow(t, id);
    expect(s.rules?.behind).toEqual([seats[1].userId]);
    expect(s.balls.map((b) => [b.id, b.lucky])).toEqual(
      expect.arrayContaining([
        [seats[0].userId, false],
        [seats[1].userId, true],
      ]),
    );
  });
});

describe("a marathon", () => {
  test("is played in turns, and every hole after the first is its room joined to the one before", async () => {
    const t = setup();
    const { id, seats } = await game(t, 2, "golf:marathon", { holes: 3, seed: 3 });
    const m = await get(t, id);
    expect(seats.map((p) => p.userId)).toContain(m.turn);
    const holes = await Promise.all([0, 1, 2].map((n) => courseOfHole(t, id, n)));
    expect(holes.map((c) => c.areas?.length ?? 0)).toEqual([0, 1, 1]);
    for (const [n, c] of holes.entries()) if (n) expect(c.areas![0].theme).toBe(holes[n - 1].theme);
    expect(holes[2].wild!.scale).toBe(2);
    const st = await stateOf(t, id);
    expect(st.total).toBe(3);
    expect(st.holes.map((h) => h?.par)).toEqual(holes.map((c) => c.par));
    const { s } = await worldNow(t, id);
    expect(s.rules?.turns).toBe(true);
    const shown = (await seats[0].as.query(api.golf.preview, { mode: "golf:marathon", settings: { holes: 3, seed: 3 } }))!;
    expect(shown.total).toBe(3);
    expect(shown.holes.every((c) => c === null || c.areas === undefined)).toBe(true);
  }, 240_000);
});

describe("Golf 3D", () => {
  test("plays turns, marathons and live rounds by Golf's rules, as a game of its own", async () => {
    const t = setup();
    const turns = await game(t, 2, "golf3d:turns", { course: 1, holes: 3 });
    const live = await game(t, 2, "golf3d:live", { course: 1, holes: 3 });
    const inTurns = await get(t, turns.id);
    expect(turns.seats.map((p) => p.userId)).toContain(inTurns.turn);
    expect((await worldNow(t, turns.id)).s.rules?.turns).toBe(true);
    expect((await get(t, live.id)).turn).toBeUndefined();
    expect((await stateOf(t, live.id)).clockAt).toBeGreaterThan(Date.now());
    expect(matchPath(inTurns)).toBe(`/golf3d/${turns.id}`);
    const link = await turns.seats[0].as.query(api.links.preview, { path: matchPath(inTurns) });
    expect(link).toMatchObject({ game: "Golf 3D", mode: "Turn-based" });
    expect(await turns.seats[0].as.query(api.matches.recent, { game: "golf" })).toEqual([]);
    await turns.seats[0].as.mutation(api.matches.resign, { id: turns.id });
    const over = await turns.seats[0].as.query(api.matches.recent, { game: "golf3d" });
    expect(over.map((m) => m._id)).toEqual([turns.id]);
  });

  test("a course is previewed for it like any other", async () => {
    const t = setup();
    const me = await signedIn(t, "Shlok");
    const p = await me.as.query(api.golf.preview, { mode: "golf3d:marathon", settings: { holes: 3, seed: 3 } });
    expect(p!.total).toBe(3);
    expect(settingsOf("golf3d:marathon").chain).toBe(1);
  });
});

describe("a generated round", () => {
  const settings = { holes: 3, seed: 41, mega: 0 };
  const rooms: Course[] = [];
  async function onMadeHoles(t: T) {
    for (const n of [0, 1, 2])
      await t.mutation(internal.golf.savePreview, { key: genKey(settings), n, course: (rooms[n] ??= roomOf(settings, n)) });
  }

  test("starts under the new item rules with a wild hole's cap, and the caddie follows the proven line at the right moment", async () => {
    const t = setup();
    await onMadeHoles(t);
    const { id, seats } = await game(t, 2, "golf:turns", { ...settings, shotTime: 60 });
    const c = await courseOfHole(t, id, 0);
    const { s } = await worldNow(t, id);
    expect(s.rules).toMatchObject({ kit: 2, cap: Math.round(c.par * 1.6) + 2 });
    expect(s.balls.every((b) => b.kit === 2)).toBe(true);
    const m = await get(t, id);
    expect(m.turn).toBe(seats[0].userId);
    await t.action(internal.golf.caddie, { id, moveCount: m.moveCount, why: "timeout" });
    const jobs = await t.run(async (ctx) =>
      (await ctx.db.system.query("_scheduled_functions").collect()).filter((j) => /golf(\.js)?:caddieShoot$/.test(j.name)),
    );
    expect(jobs).toHaveLength(1);
    await t.mutation(internal.golf.caddieShoot, jobs[0].args[0] as FunctionArgs<typeof internal.golf.caddieShoot>);
    await settle(t, id, 60);
    const after = await get(t, id);
    expect(after.turn).toBe(seats[1].userId);
  }, 120_000);

  test("Drop sends a stuck ball back to its checkpoint for a stroke and passes the turn", async () => {
    const t = setup();
    await onMadeHoles(t);
    const { id, seats } = await game(t, 2, "golf:turns", settings);
    const w = await worldOfMatch(t, id);
    const now = () => Math.floor(((Date.now() - w.startAt) * TPS) / 1000);
    const c = await courseOfHole(t, id, 0);
    const line = c.line![0];
    const a = Math.atan2(line.to.y - line.from.y, line.to.x - line.from.x);
    await seats[0].as.mutation(api.golf.act, { worldId: w._id, kind: "shot", clientTick: now(), seq: 1, a, p: 0.12 });
    await settle(t, id, 15);
    expect((await get(t, id)).turn).toBe(seats[1].userId);
    await seats[1].as.mutation(api.golf.act, { worldId: w._id, kind: "shot", clientTick: now(), seq: 1, a, p: 0.05 });
    await settle(t, id, 15);
    expect((await get(t, id)).turn).toBe(seats[1].userId);
    const moves = (await get(t, id)).moveCount;
    await seats[1].as.mutation(api.golf.act, { worldId: w._id, kind: "drop", clientTick: now(), seq: 2 });
    await settle(t, id, 8);
    const { s } = await worldNow(t, id);
    const b = s.balls.find((x) => x.id === seats[1].userId)!;
    expect(b.strokes).toBe(2);
    expect(Math.hypot(b.x - b.home!.x, b.y - b.home!.y)).toBeLessThan(1);
    expect((await get(t, id)).moveCount).toBeGreaterThan(moves);
  }, 120_000);
});

describe("seeds", () => {
  test("a game's seed is rolled when it's made, shown, and a rematch rolls a new one", async () => {
    const t = setup();
    const { id, players } = await game(t, 2, "golf:turns", { holes: 6 }, false);
    const m = await get(t, id);
    expect(m.settings?.seed).toBeGreaterThan(0);
    await players[0].as.mutation(api.matches.resign, { id });
    await players[0].as.mutation(api.matches.rematch, { id });
    const next = await get(t, (await players[1].as.mutation(api.matches.rematch, { id }))!);
    expect(next).toMatchObject({ status: "active", rematchOf: id, settings: { holes: 6, seed: expect.any(Number) } });
    expect(next.settings?.seed).toBeGreaterThan(0);
    expect(next.settings?.seed).not.toBe(m.settings?.seed);
    expect((await get(t, id)).settings?.seed, "the old one stays, to replay").toBe(m.settings?.seed);
  });
});

describe("previews", () => {
  test("a course made by hand shows its holes straight away", async () => {
    const t = setup();
    const me = await signedIn(t);
    const p = await me.as.query(api.golf.preview, { mode: "golf:turns", settings: { course: 2, holes: 3 } });
    expect(p!.holes.map((h) => h?.name)).toEqual(["Thin Ice", "Zamboni", "Snowplow"]);
  });

  test("changing the seed stops making the old one's holes, unless somebody else is still looking", async () => {
    const t = setup();
    const [me, other] = [await signedIn(t, "Chris"), await signedIn(t, "Sam")];
    const ask = (who: typeof me, seed: number) =>
      who.as.mutation(api.golf.requestPreview, { mode: "golf:turns", settings: { holes: 3, seed } });
    const lanes = () => t.run(async (ctx) => (await ctx.db.system.query("_scheduled_functions").collect()).length);
    const next = (seed: number) => t.query(internal.golf.previewNext, { key: genKey({ seed }), n: 0 });
    await ask(me, 1);
    await ask(other, 1);
    expect(await lanes()).toBe(2);
    await ask(me, 2);
    expect([await next(1), await next(2)]).toEqual(["make", "make"]);
    await ask(other, 2);
    expect([await next(1), await next(2)]).toEqual(["stop", "make"]);
    expect(await lanes()).toBe(4);
    await ask(me, 1);
    expect(await next(1)).toBe("make");
    expect(await lanes(), "going back to it starts it again").toBe(6);
    expect(await next(3), "nobody ever asked for it").toBe("stop");
  });

  test("a generated one fills in, and a game on that seed plays exactly those holes", async () => {
    const t = setup();
    const me = await signedIn(t);
    const settings = { holes: 3, seed: 778 };
    expect((await me.as.query(api.golf.preview, { mode: "golf:turns", settings }))!.holes).toEqual([null, null, null]);
    await me.as.mutation(api.golf.requestPreview, { mode: "golf:turns", settings });
    await me.as.mutation(api.golf.requestPreview, { mode: "golf:turns", settings });
    const jobs = await t.run((ctx) => ctx.db.query("golfPreviewJobs").collect());
    expect(jobs).toHaveLength(1);
    for (const lane of [0, 1]) await t.action(internal.golf.makePreview, { key: jobs[0].key, total: 3, seed: 778, n: lane });
    const shown = (await me.as.query(api.golf.preview, { mode: "golf:turns", settings }))!.holes;
    expect(shown.every((h) => h !== null)).toBe(true);
    const { id } = await game(t, 2, "golf:turns", settings);
    for (let n = 0; n < 3; n++) {
      const played = await courseOfHole(t, id, n);
      expect({ ...played, id: "" }).toEqual({ ...shown[n]!, id: "" });
    }
  }, 120_000);
});
