import { describe, expect, test } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { setup, signedIn } from "../test.setup";
import {
  ITEMS,
  START_DICE,
  adjacent,
  canTake,
  freshKit,
  buildFloor,
  campSpots,
  plan,
  roomAt,
  stockOf,
  type Floor,
  type Spot,
} from "./engine";

type T = ReturnType<typeof setup>;
type As = Awaited<ReturnType<typeof signedIn>>["as"];

const BIG = [20, 20, 20, 20, 20, 20];

async function down(t: T, name = "Shlok") {
  const p = await signedIn(t, name);
  await p.as.mutation(api.cungeon.enter, {});
  return p;
}

const view = async (as: As) => (await as.query(api.cungeon.view, {}))!;
const mine = async (as: As, userId: Id<"users">) => (await view(as)).players.find((p) => p.userId === userId)!;
const floorOf = (v: Awaited<ReturnType<typeof view>>) => buildFloor(v.floor.seed, v.floor.depth, v.floor.wyrm);

async function startRun(as: As, mode: "coop" | "versus" | "endless" = "coop") {
  const v = await view(as);
  await as.mutation(api.cungeon.start, { mode, n: v.floor.n });
  const after = await view(as);
  return { v: after, f: floorOf(after) };
}

async function place(t: T, userId: Id<"users">, at: Spot, patch: Record<string, unknown> = {}) {
  await t.run(async (ctx) => {
    const p = (await ctx.db
      .query("cungeonPlayers")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique())!;
    await ctx.db.patch(p._id, { x: at.x, y: at.y, at: Date.now(), ...patch });
  });
}

async function clearMonsters(t: T, keep: (e: { kind: string; guard?: boolean }) => boolean = () => false) {
  await t.run(async (ctx) => {
    for (const e of await ctx.db.query("cungeonEnemies").collect()) if (!keep(e)) await ctx.db.delete(e._id);
  });
}

async function patchFloor(t: T, patch: Record<string, unknown>) {
  await t.run(async (ctx) => {
    const floor = (await ctx.db.query("cungeonFloors").first())!;
    await ctx.db.patch(floor._id, patch);
  });
}

function beside(f: Floor, thing: Spot) {
  const from = campSpots(f)[0];
  const walk = plan(f, from, thing, [...f.chests, f.fire, f.merchant], [thing])!;
  return walk.path.at(-1) ?? from;
}

async function pushes(t: T) {
  return await t.run(async (ctx) =>
    (await ctx.db.system.query("_scheduled_functions").collect()).filter((j) => j.name.startsWith("push")).map((j) => j.args[0]),
  );
}

async function fightUntil(
  as: As,
  t: T,
  userId: Id<"users">,
  spot: Spot,
  done: (r: Awaited<ReturnType<typeof as.mutation<typeof api.cungeon.fight>>>) => boolean,
) {
  for (let i = 0; ; i++) {
    expect(i, "the fight ends").toBeLessThan(200);
    await place(t, userId, spot, { hp: 99, maxHp: 99 });
    const r = await as.mutation(api.cungeon.fight, {});
    if (done(r)) return r;
  }
}

describe("camp and starting a run", () => {
  test("coming down puts you at camp with no run going and no monsters about", async () => {
    const t = setup();
    const { as, userId } = await down(t);
    await as.mutation(api.cungeon.enter, {});
    const v = await view(as);
    const f = floorOf(v);
    expect(v.run.state).toBe("camp");
    expect(v.enemies).toEqual([]);
    expect(v.chests).toEqual([]);
    expect(v.players).toHaveLength(1);
    const me = v.players[0];
    expect(me.userId).toBe(userId);
    expect(roomAt(me.x, me.y)).toBe(f.start);
    expect(me).toMatchObject({ hp: 10, maxHp: 10, dice: START_DICE, gold: 0, seen: [f.start], items: [], bag: [] });
    expect(v.events.map((e) => e.text)).toEqual(["Shlok came down into the cave"]);
    const chris = await down(t, "Chris");
    expect((await view(chris.as)).players).toHaveLength(2);
  });

  test("signed out sees nothing", async () => {
    const t = setup();
    await down(t);
    expect(await t.query(api.cungeon.view, {})).toBeNull();
  });

  test("starting a run stocks floor 1, resets everyone at camp, tells the others, and only happens once", async () => {
    const t = setup();
    const shlok = await down(t);
    const chris = await down(t, "Chris");
    await place(t, chris.userId, { x: 1, y: 1 }, { gold: 99, dice: BIG });
    const n = (await view(shlok.as)).floor.n;
    await shlok.as.mutation(api.cungeon.start, { mode: "coop", n });
    await chris.as.mutation(api.cungeon.start, { mode: "versus", n });
    const v = await view(chris.as);
    const f = floorOf(v);
    expect(v.run).toMatchObject({ state: "on", mode: "coop", floors: 5 });
    expect(v.floor).toMatchObject({ n: n + 1, depth: 1, wyrm: false });
    expect(v.enemies.map(({ kind, x, y, elite }) => ({ kind, x, y, elite }))).toEqual(f.enemies);
    expect(v.enemies.filter((e) => e.guard).map((e) => e.kind)).toEqual(["troll"]);
    expect(v.chests).toHaveLength(f.chests.length);
    expect(v.shop).toEqual(stockOf(v.floor.seed, 1));
    for (const p of v.players) {
      expect(roomAt(p.x, p.y)).toBe(f.start);
      expect(p).toMatchObject({ gold: 0, dice: START_DICE, kills: 0, down: false, below: false });
    }
    expect(v.events[0].text).toBe("Shlok started a Co-op run. Beat the cave wyrm on floor 5 together.");
    expect(await pushes(t)).toEqual([expect.objectContaining({ userId: chris.userId, body: "Shlok started a Co-op run" })]);
  });
});

describe("walking and fighting", () => {
  test("walking records the path for everyone to animate and lights up the rooms passed through", async () => {
    const t = setup();
    const { as, userId } = await down(t);
    const { f } = await startRun(as);
    await clearMonsters(t);
    const target = f.rooms.find((r) => r.kind === "quiet")!;
    const before = await mine(as, userId);
    await as.mutation(api.cungeon.move, { x: target.x, y: target.y });
    const after = await mine(as, userId);
    expect([after.x, after.y]).toEqual([target.x, target.y]);
    expect(after.path.slice(0, 2)).toEqual([before.x, before.y]);
    expect(after.path.slice(-2)).toEqual([target.x, target.y]);
    expect(after.seen).toContain(target.id);
    await expect(as.mutation(api.cungeon.move, { x: 0, y: 0 })).rejects.toThrow("You can't get there.");
  });

  test("tapping a monster starts a fight; killing it pays gold and counts a kill", async () => {
    const t = setup();
    const { as, userId } = await down(t);
    const { v } = await startRun(as);
    const foe = v.enemies.find((e) => !e.guard)!;
    const r = await as.mutation(api.cungeon.move, { x: foe.x, y: foe.y });
    expect(r.engaged).toBe(foe.id);
    const me = await mine(as, userId);
    expect(adjacent(me, foe)).toBe(true);
    await expect(as.mutation(api.cungeon.move, { x: me.x, y: me.y })).rejects.toThrow("Fight it or run.");
    await fightUntil(as, t, userId, me, (res) => !res.gone && res.killed);
    const after = await view(as);
    expect(after.enemies.find((e) => e.id === foe.id)).toBeUndefined();
    expect(after.players[0]).toMatchObject({ fighting: null, kills: 1 });
    expect(after.players[0].gold).toBeGreaterThan(0);
    expect(after.events[0].text).toMatch(/^Shlok slew the /);
    const roll = after.events.find((e) => e.kind === "roll")!;
    expect(roll.text).toContain(`rolled ${roll.totals![0]} vs ${roll.totals![1]}`);
  });

  test("running puts you back a step, but you can't outrun a ghost", async () => {
    const t = setup();
    const { as, userId } = await down(t);
    const { v } = await startRun(as);
    const foe = v.enemies.find((e) => !e.guard)!;
    await as.mutation(api.cungeon.move, { x: foe.x, y: foe.y });
    const engaged = await mine(as, userId);
    await place(t, userId, engaged, { hp: 50, maxHp: 50 });
    await as.mutation(api.cungeon.run, {});
    const after = await mine(as, userId);
    expect(after.fighting).toBeNull();
    expect(adjacent(after, engaged)).toBe(true);

    await t.run(async (ctx) => ctx.db.patch(foe.id, { kind: "ghost" }));
    await place(t, userId, engaged, { fighting: foe.id, back: { x: after.x, y: after.y }, hp: 50 });
    await as.mutation(api.cungeon.run, {});
    expect(await mine(as, userId)).toMatchObject({ fighting: foe.id, hp: 49, x: engaged.x, y: engaged.y });
    await place(t, userId, engaged, { items: ["boots"] });
    await as.mutation(api.cungeon.run, {});
    expect((await mine(as, userId)).fighting, "swift boots outrun anything").toBeNull();
  });

  test("everyone on the same monster gets +1, and in co-op they all get the gold", async () => {
    const t = setup();
    const shlok = await down(t);
    const chris = await down(t, "Chris");
    const { v } = await startRun(shlok.as);
    const foe = v.enemies.find((e) => !e.guard)!;
    await shlok.as.mutation(api.cungeon.move, { x: foe.x, y: foe.y });
    const spot = await mine(shlok.as, shlok.userId);
    await place(t, chris.userId, spot, { fighting: foe.id });
    const r = await fightUntil(chris.as, t, chris.userId, spot, (res) => !res.gone && res.killed);
    expect(r.gone).toBe(false);
    const after = await view(shlok.as);
    const [s, c] = [shlok.userId, chris.userId].map((id) => after.players.find((p) => p.userId === id)!);
    expect(s.fighting).toBeNull();
    expect(s.gold).toBeGreaterThan(0);
    expect(c.kills).toBe(1);
    expect(after.events[0].text).toMatch(/^Chris and Shlok slew the .* gold each$/);
    expect(await pushes(t)).toEqual([expect.objectContaining({ userId: chris.userId })]);
  });

  test("in versus, the last hit splits the gold by damage dealt and tells whoever helped", async () => {
    const t = setup();
    const shlok = await down(t);
    const chris = await down(t, "Chris");
    const { v } = await startRun(shlok.as, "versus");
    const foe = v.enemies.find((e) => !e.guard)!;
    await t.run(async (ctx) => ctx.db.patch(foe.id, { hp: 1, purse: 40, dealt: [{ userId: shlok.userId, n: 9 }] }));
    await shlok.as.mutation(api.cungeon.move, { x: foe.x, y: foe.y });
    const spot = await mine(shlok.as, shlok.userId);
    await place(t, chris.userId, spot, { fighting: foe.id });
    await fightUntil(chris.as, t, chris.userId, spot, (res) => !res.gone && res.killed);
    const after = await view(shlok.as);
    const [s, c] = [shlok.userId, chris.userId].map((id) => after.players.find((p) => p.userId === id)!);
    expect(s.fighting).toBeNull();
    expect(s.gold).toBeGreaterThan(c.gold);
    expect(after.events[0].text).toMatch(/split the rest by damage$/);
    expect((await pushes(t)).at(-1)).toMatchObject({ userId: shlok.userId, body: expect.stringMatching(/Your share: \d+ gold$/) });
  });

  test("in versus, someone who hurt a monster and took the stairs banks their share when it dies", async () => {
    const t = setup();
    const shlok = await down(t);
    const chris = await down(t, "Chris");
    const { v } = await startRun(shlok.as, "versus");
    const foe = v.enemies.find((e) => !e.guard)!;
    await t.run(async (ctx) => ctx.db.patch(foe.id, { hp: 1, purse: 40, dealt: [{ userId: shlok.userId, n: 9 }] }));
    await place(t, shlok.userId, { x: 1, y: 1 }, { below: true, banked: 0 });
    await chris.as.mutation(api.cungeon.move, { x: foe.x, y: foe.y });
    const spot = await mine(chris.as, chris.userId);
    await fightUntil(chris.as, t, chris.userId, spot, (res) => !res.gone && res.killed);
    const s = await mine(shlok.as, shlok.userId);
    expect(s.banked).toBeGreaterThan(0);
    expect(s.gold).toBe(0);
  });

  test("in versus, a last hit on a monster nobody else hurt takes all the gold and pushes whoever was fighting it", async () => {
    const t = setup();
    const shlok = await down(t);
    const chris = await down(t, "Chris");
    const { v } = await startRun(shlok.as, "versus");
    const foe = v.enemies.find((e) => !e.guard)!;
    await shlok.as.mutation(api.cungeon.move, { x: foe.x, y: foe.y });
    const spot = await mine(shlok.as, shlok.userId);
    await place(t, chris.userId, spot, { fighting: foe.id });
    await fightUntil(chris.as, t, chris.userId, spot, (res) => !res.gone && res.killed);
    expect(await mine(shlok.as, shlok.userId)).toMatchObject({ fighting: null, gold: 0 });
    expect((await pushes(t)).at(-1)).toMatchObject({
      userId: shlok.userId,
      body: expect.stringMatching(/^Chris stole your .* kill$/),
    });
  });

  test("a goblin pockets the gold it takes off you, and you get it back when it dies", async () => {
    const t = setup();
    const { as, userId } = await down(t);
    const { v } = await startRun(as);
    const foe = v.enemies.find((e) => !e.guard)!;
    await t.run(async (ctx) => ctx.db.patch(foe.id, { kind: "goblin", dice: [20, 20, 20], hp: 50, maxHp: 50 }));
    await as.mutation(api.cungeon.move, { x: foe.x, y: foe.y });
    const spot = await mine(as, userId);
    for (let i = 0; ; i++) {
      expect(i).toBeLessThan(100);
      await place(t, userId, spot, { hp: 99, maxHp: 99, gold: 100, dice: [4] });
      const r = await as.mutation(api.cungeon.fight, {});
      if (!r.gone && r.round.toMe > 0) break;
    }
    const purse = await t.run(async (ctx) => (await ctx.db.get(foe.id))!.purse!);
    expect(purse).toBeGreaterThan(0);
    expect((await mine(as, userId)).gold).toBe(100 - purse);
    await t.run(async (ctx) => ctx.db.patch(foe.id, { hp: 1, dice: [4] }));
    await place(t, userId, spot, { gold: 0, dice: BIG });
    await fightUntil(as, t, userId, spot, (r) => !r.gone && r.killed);
    expect((await mine(as, userId)).gold).toBeGreaterThan(purse);
  });
});

describe("knockouts edge cases", () => {
  test("if the last one standing goes idle while a teammate is down, the run is lost once they've been gone a while", async () => {
    const t = setup();
    const shlok = await down(t);
    const chris = await down(t, "Chris");
    const { v, f } = await startRun(shlok.as);
    const foe = v.enemies.find((e) => !e.guard)!;
    await shlok.as.mutation(api.cungeon.move, { x: foe.x, y: foe.y });
    const spot = await mine(shlok.as, shlok.userId);
    await t.run(async (ctx) => ctx.db.patch(foe.id, { dice: [20, 20, 20] }));
    await place(t, chris.userId, campSpots(f)[1], { at: Date.now() });
    for (let i = 0; ; i++) {
      expect(i).toBeLessThan(100);
      await place(t, shlok.userId, spot, { hp: 1, dice: [4] });
      const r = await shlok.as.mutation(api.cungeon.fight, {});
      if (!r.gone && r.down) break;
    }
    const jobs = await t.run(async (ctx) => (await ctx.db.system.query("_scheduled_functions").collect()).map((j) => j.name));
    expect(jobs.some((name) => name.includes("settleLater"))).toBe(true);
    await place(t, chris.userId, campSpots(f)[1], { at: Date.now() - 4 * 60_000 });
    await t.mutation(internal.cungeon.settleLater, { n: (await view(shlok.as)).floor.n });
    expect((await view(shlok.as)).run.state).toBe("lost");
  });

  test("spiked mail that kills a monster on a roll you lost still lets its hit land", async () => {
    const t = setup();
    const { as, userId } = await down(t);
    const { v } = await startRun(as);
    const foe = v.enemies.find((e) => !e.guard)!;
    await as.mutation(api.cungeon.move, { x: foe.x, y: foe.y });
    const spot = await mine(as, userId);
    for (let i = 0; ; i++) {
      expect(i).toBeLessThan(100);
      await t.run(async (ctx) => ctx.db.patch(foe.id, { hp: 1, dice: [20, 20], fury: 0 }));
      await place(t, userId, spot, { hp: 50, maxHp: 50, dice: [4], items: ["spikes"], fighting: foe.id });
      const r = await as.mutation(api.cungeon.fight, {});
      if (r.gone || !r.killed) continue;
      if (r.round.toMe === 0) continue;
      expect((await mine(as, userId)).hp).toBe(50 - r.round.toMe);
      return;
    }
  });
});

describe("knockouts", () => {
  test("in co-op you go down where you fell; a teammate walks over to pick you up", async () => {
    const t = setup();
    const shlok = await down(t);
    const chris = await down(t, "Chris");
    const { v, f } = await startRun(shlok.as);
    const foe = v.enemies.find((e) => !e.guard)!;
    await shlok.as.mutation(api.cungeon.move, { x: foe.x, y: foe.y });
    const spot = await mine(shlok.as, shlok.userId);
    await t.run(async (ctx) => ctx.db.patch(foe.id, { dice: [20, 20, 20] }));
    await place(t, chris.userId, campSpots(f)[1], { at: Date.now() });
    for (let i = 0; ; i++) {
      expect(i).toBeLessThan(100);
      await place(t, shlok.userId, spot, { hp: 1, dice: [4], gold: 30 });
      const r = await shlok.as.mutation(api.cungeon.fight, {});
      if (!r.gone && r.down) break;
    }
    const after = await mine(shlok.as, shlok.userId);
    expect(after).toMatchObject({ down: true, x: spot.x, y: spot.y, gold: 30, fighting: null });
    expect((await view(shlok.as)).run.state).toBe("on");
    expect((await pushes(t)).at(-1)).toMatchObject({ userId: chris.userId, body: "Shlok is down on floor 1. Go pick them up." });
    await expect(shlok.as.mutation(api.cungeon.move, { x: f.fire.x, y: f.fire.y })).rejects.toThrow("You're down.");

    await clearMonsters(t);
    await chris.as.mutation(api.cungeon.move, { x: spot.x, y: spot.y });
    const helper = await mine(chris.as, chris.userId);
    expect(adjacent(helper, spot)).toBe(true);
    expect(await mine(shlok.as, shlok.userId)).toMatchObject({ down: false, hp: 4 });
    expect((await view(shlok.as)).events[0].text).toBe("Chris picked Shlok back up");
  });

  test("when everyone's down the run is lost and goes in the record", async () => {
    const t = setup();
    const { as, userId } = await down(t);
    const { v } = await startRun(as, "endless");
    const foe = v.enemies.find((e) => !e.guard)!;
    await as.mutation(api.cungeon.move, { x: foe.x, y: foe.y });
    const spot = await mine(as, userId);
    await t.run(async (ctx) => ctx.db.patch(foe.id, { dice: [20, 20, 20] }));
    for (let i = 0; ; i++) {
      expect(i).toBeLessThan(100);
      await place(t, userId, spot, { hp: 1, dice: [4] });
      const r = await as.mutation(api.cungeon.fight, {});
      if (!r.gone && r.down) break;
    }
    const after = await view(as);
    expect(after.run.state).toBe("lost");
    expect(after.runs[0]).toMatchObject({
      mode: "endless",
      depth: 1,
      won: false,
      players: [expect.objectContaining({ userId, downs: 1 })],
    });
    expect(after.events[0].text).toBe("Everyone's down on floor 1. The cave wins this time.");
  });

  test("a phoenix feather gets you back up once", async () => {
    const t = setup();
    const { as, userId } = await down(t);
    const { v } = await startRun(as);
    const foe = v.enemies.find((e) => !e.guard)!;
    await as.mutation(api.cungeon.move, { x: foe.x, y: foe.y });
    const spot = await mine(as, userId);
    await t.run(async (ctx) => ctx.db.patch(foe.id, { dice: [20, 20, 20], hp: 99 }));
    for (let i = 0; ; i++) {
      expect(i).toBeLessThan(100);
      await place(t, userId, spot, { hp: 1, maxHp: 10, dice: [4], items: ["feather"] });
      await as.mutation(api.cungeon.fight, {});
      if ((await mine(as, userId)).items.length === 0) break;
    }
    expect(await mine(as, userId)).toMatchObject({ hp: 5, down: false, items: [] });
  });

  test("in versus a knockout drops your gold for anyone to scoop up and sends you to camp with your kit", async () => {
    const t = setup();
    const shlok = await down(t);
    const chris = await down(t, "Chris");
    const { v, f } = await startRun(shlok.as, "versus");
    const foe = v.enemies.find((e) => !e.guard)!;
    await shlok.as.mutation(api.cungeon.move, { x: foe.x, y: foe.y });
    const spot = await mine(shlok.as, shlok.userId);
    await t.run(async (ctx) => ctx.db.patch(foe.id, { dice: [20, 20, 20] }));
    for (let i = 0; ; i++) {
      expect(i).toBeLessThan(100);
      await place(t, shlok.userId, spot, { hp: 1, dice: [4], gold: 40, edge: 2 });
      const r = await shlok.as.mutation(api.cungeon.fight, {});
      if (!r.gone && r.down) break;
    }
    const me = await mine(shlok.as, shlok.userId);
    expect(roomAt(me.x, me.y)).toBe(f.start);
    expect(me).toMatchObject({ gold: 0, edge: 2, down: false, hp: me.maxHp });
    expect((await view(shlok.as)).piles).toEqual([expect.objectContaining({ x: spot.x, y: spot.y, gold: 40 })]);
    await clearMonsters(t);
    await chris.as.mutation(api.cungeon.move, { x: spot.x, y: spot.y });
    expect(await mine(chris.as, chris.userId)).toMatchObject({ gold: 40 });
  });
});

describe("chests, items and the merchant", () => {
  test("a chest pays gold, offers three items you can take or skip, and pays once", async () => {
    const t = setup();
    const { as, userId } = await down(t);
    const { v, f } = await startRun(as);
    await clearMonsters(t);
    const chest = v.chests[0];
    await place(t, userId, beside(f, chest));
    await as.mutation(api.cungeon.move, { x: chest.x, y: chest.y });
    const after = await view(as);
    const me = after.players[0];
    expect(after.chests.find((c) => c.id === chest.id)!.opened).toBe(true);
    expect(me.gold).toBeGreaterThanOrEqual(4);
    expect(me.offer).toHaveLength(3);
    await expect(as.mutation(api.cungeon.move, { x: me.x, y: me.y })).rejects.toThrow("Pick an item first.");
    await as.mutation(api.cungeon.pick, { item: "nope" });
    expect((await mine(as, userId)).offer).toHaveLength(3);
    await as.mutation(api.cungeon.pick, { item: me.offer[0] });
    expect((await mine(as, userId)).offer).toEqual([]);
    expect((await view(as)).events[0].kind).toBe("boon");
    const gold = (await mine(as, userId)).gold;
    await as.mutation(api.cungeon.move, { x: chest.x, y: chest.y });
    expect((await mine(as, userId)).gold).toBe(gold);
  });

  test("a lantern picked up mid-floor shows this floor's stairs too", async () => {
    const t = setup();
    const { as, userId } = await down(t);
    const { f } = await startRun(as);
    await place(t, userId, { x: 1, y: 1 }, { offer: ["lantern", "edge", "luck"] });
    await as.mutation(api.cungeon.pick, { item: "lantern" });
    expect((await mine(as, userId)).seen).toContain(roomAt(f.stairs.x, f.stairs.y));
  });

  test("skipping an offer throws it away", async () => {
    const t = setup();
    const { as, userId } = await down(t);
    await startRun(as);
    await place(t, userId, { x: 1, y: 1 }, { offer: ["die", "edge", "luck"] });
    await as.mutation(api.cungeon.skip, {});
    expect((await mine(as, userId)).offer).toEqual([]);
  });

  test("a mimic chest bites: opening it starts a fight", async () => {
    const t = setup();
    const { as, userId } = await down(t);
    await startRun(as);
    let f!: Floor;
    for (let seed = 1; ; seed++) {
      f = buildFloor(seed, 2);
      if (f.chests.some((c) => c.mimic)) {
        await patchFloor(t, { seed, depth: 2 });
        break;
      }
    }
    await t.run(async (ctx) => {
      for (const c of await ctx.db.query("cungeonChests").collect()) await ctx.db.delete(c._id);
      const floorId = (await ctx.db.query("cungeonFloors").first())!._id;
      for (const c of f.chests) await ctx.db.insert("cungeonChests", { floorId, x: c.x, y: c.y });
    });
    await clearMonsters(t);
    const mimic = f.chests.find((c) => c.mimic)!;
    await place(t, userId, beside(f, mimic));
    const r = await as.mutation(api.cungeon.move, { x: mimic.x, y: mimic.y });
    const v = await view(as);
    expect(v.enemies).toEqual([expect.objectContaining({ kind: "mimic", x: mimic.x, y: mimic.y, id: r.engaged })]);
    expect(v.chests.some((c) => c.x === mimic.x && c.y === mimic.y)).toBe(false);
    expect(v.events[0].text).toBe("The chest Shlok opened was a mimic!");
    await fightUntil(as, t, userId, await mine(as, userId), (res) => !res.gone && res.killed);
    expect((await mine(as, userId)).offer.length).toBeGreaterThan(0);
  });

  test("the merchant sells each ware once a floor, and potions while your bag has room, to anyone beside them with the gold", async () => {
    const t = setup();
    const { as, userId } = await down(t);
    const { v, f } = await startRun(as);
    await clearMonsters(t);
    await expect(as.mutation(api.cungeon.buy, { item: "potion" })).rejects.toThrow("Walk up to the merchant first.");
    await place(t, userId, campSpots(f)[0]);
    const r = await as.mutation(api.cungeon.move, { x: f.merchant.x, y: f.merchant.y });
    expect(r).toMatchObject({ shop: true });
    await place(t, userId, beside(f, f.merchant), { gold: 5 });
    await expect(as.mutation(api.cungeon.buy, { item: "potion" })).rejects.toThrow(`That's ${v.shop[0].price} gold. You have 5.`);
    await place(t, userId, beside(f, f.merchant), { gold: 500 });
    await as.mutation(api.cungeon.buy, { item: "potion" });
    const me = await mine(as, userId);
    expect(me).toMatchObject({ gold: 500 - v.shop[0].price, bag: ["potion"], bought: [] });
    await as.mutation(api.cungeon.buy, { item: "potion" });
    expect((await mine(as, userId)).bag).toEqual(["potion", "potion"]);
    const ware = v.shop.find((w) => w.item !== "potion" && canTake(freshKit(), w.item))!;
    await as.mutation(api.cungeon.buy, { item: ware.item });
    await expect(as.mutation(api.cungeon.buy, { item: ware.item })).rejects.toThrow("You already bought that here.");
    const missing = Object.keys(ITEMS).find((i) => !v.shop.some((w) => w.item === i))!;
    await expect(as.mutation(api.cungeon.buy, { item: missing })).rejects.toThrow("The merchant doesn't have that.");
    await place(t, userId, beside(f, f.merchant), { bag: ["bomb", "bomb", "bomb"], bought: [] });
    await expect(as.mutation(api.cungeon.buy, { item: "potion" })).rejects.toThrow("Your bag is full.");
  });

  test("bag items: a potion heals, a map shows the floor, a bomb hurts what you fight, smoke gets you out", async () => {
    const t = setup();
    const { as, userId } = await down(t);
    const { v, f } = await startRun(as);
    await place(t, userId, { x: 1, y: 1 }, { hp: 2, bag: ["potion", "map"] });
    await expect(as.mutation(api.cungeon.use, { item: "bomb" })).rejects.toThrow("You don't have that.");
    await as.mutation(api.cungeon.use, { item: "potion" });
    await as.mutation(api.cungeon.use, { item: "map" });
    expect(await mine(as, userId)).toMatchObject({ hp: 8, bag: [] });
    expect((await mine(as, userId)).seen).toHaveLength(f.rooms.length);

    const foe = v.enemies.find((e) => !e.guard)!;
    await place(t, userId, campSpots(f)[0], { bag: ["bomb", "smoke"] });
    await as.mutation(api.cungeon.move, { x: foe.x, y: foe.y });
    await t.run(async (ctx) => ctx.db.patch(foe.id, { hp: 10, maxHp: 10 }));
    await as.mutation(api.cungeon.use, { item: "bomb" });
    expect((await view(as)).enemies.find((e) => e.id === foe.id)!.hp).toBe(6);
    await as.mutation(api.cungeon.use, { item: "smoke" });
    expect(await mine(as, userId)).toMatchObject({ fighting: null, bag: [] });
  });
});

describe("the stairs", () => {
  test("they're sealed until the guardian falls; then whoever takes them waits below and the floor turns over when everyone's there", async () => {
    const t = setup();
    const shlok = await down(t);
    const chris = await down(t, "Chris");
    const { v, f } = await startRun(shlok.as);
    await clearMonsters(t, (e) => !!e.guard);
    await place(t, shlok.userId, campSpots(f)[0]);
    const guard = v.enemies.find((e) => e.guard)!;
    const near = plan(f, campSpots(f)[0], f.stairs, [...f.chests, f.fire, f.merchant], [])!.path;
    expect(near.length).toBeGreaterThan(0);
    await place(t, shlok.userId, f.stairs);
    await expect(shlok.as.mutation(api.cungeon.move, { x: f.stairs.x, y: f.stairs.y })).rejects.toThrow(
      "The stairs are sealed until the cave troll falls.",
    );
    await t.run(async (ctx) => ctx.db.delete(guard.id));
    await place(t, shlok.userId, campSpots(f)[0]);
    await place(t, chris.userId, { x: 2, y: 2 }, { down: true, hp: 0, maxHp: 12 });
    await shlok.as.mutation(api.cungeon.move, { x: f.stairs.x, y: f.stairs.y });
    const after = await view(shlok.as);
    expect(after.floor.depth).toBe(2);
    expect(after.run.descendAt).toBeNull();
    const f2 = floorOf(after);
    for (const p of after.players) {
      expect(roomAt(p.x, p.y)).toBe(f2.start);
      expect(p).toMatchObject({ below: false, down: false });
    }
    expect(after.players.find((p) => p.userId === chris.userId)!.hp, "a downed teammate is hauled down with a third of their health").toBe(
      4,
    );
    expect(after.events[0].text).toMatch(/^Floor 2\./);
  });

  test("taking the stairs starts a 30 second countdown for whoever's still up, and it only turns the floor once", async () => {
    const t = setup();
    const shlok = await down(t);
    const chris = await down(t, "Chris");
    const { f } = await startRun(shlok.as, "versus");
    await clearMonsters(t);
    await place(t, chris.userId, campSpots(f)[1], { at: Date.now() });
    await place(t, shlok.userId, campSpots(f)[0], { gold: 55 });
    await shlok.as.mutation(api.cungeon.move, { x: f.stairs.x, y: f.stairs.y });
    const v = await view(shlok.as);
    expect(v.floor.depth).toBe(1);
    expect(v.run.descendAt).toBeGreaterThan(Date.now());
    expect(await mine(shlok.as, shlok.userId)).toMatchObject({ below: true, gold: 0, banked: 55 });
    expect(v.events[0].text).toBe("Shlok took the stairs and banked 55 gold");
    await expect(shlok.as.mutation(api.cungeon.move, { x: 1, y: 1 })).rejects.toThrow("You're at the bottom of the stairs");
    await t.mutation(internal.cungeon.descendLater, { n: v.floor.n });
    const next = await view(shlok.as);
    expect(next.floor.depth).toBe(2);
    await t.mutation(internal.cungeon.descendLater, { n: v.floor.n });
    expect((await view(shlok.as)).floor.depth).toBe(2);
  });

  test("a tap made on the last floor does nothing on the next one, and a phone that doesn't say its floor still plays", async () => {
    const t = setup();
    const { as, userId } = await down(t);
    const { v } = await startRun(as);
    const old = v.floor.n;
    await t.mutation(internal.cungeon.descendLater, { n: old });
    const now = await view(as);
    const f = floorOf(now);
    expect(now.floor.n).toBe(old + 1);
    await clearMonsters(t);
    await place(t, userId, beside(f, f.merchant), { gold: 500, offer: ["edge", "bomb"], bag: ["potion"], hp: 3 });
    const before = await mine(as, userId);
    const step = campSpots(f).find((s) => s.x !== before.x || s.y !== before.y)!;
    const late = "You're on a new floor now.";
    await expect(as.mutation(api.cungeon.move, { ...step, n: old })).rejects.toThrow(late);
    await expect(as.mutation(api.cungeon.fight, { n: old })).rejects.toThrow(late);
    await expect(as.mutation(api.cungeon.run, { n: old })).rejects.toThrow(late);
    await expect(as.mutation(api.cungeon.pick, { item: "edge", n: old })).rejects.toThrow(late);
    await expect(as.mutation(api.cungeon.skip, { n: old })).rejects.toThrow(late);
    await expect(as.mutation(api.cungeon.buy, { item: "potion", n: old })).rejects.toThrow(late);
    await expect(as.mutation(api.cungeon.use, { item: "potion", n: old })).rejects.toThrow(late);
    expect(await mine(as, userId)).toEqual(before);

    await as.mutation(api.cungeon.pick, { item: "edge", n: now.floor.n });
    await as.mutation(api.cungeon.buy, { item: "potion" });
    expect(await mine(as, userId)).toMatchObject({ edge: before.edge + 1, offer: [], bag: ["potion", "potion"] });
    await as.mutation(api.cungeon.move, { ...step, n: now.floor.n });
    expect(await mine(as, userId)).toMatchObject(step);
  });

  test("killing the wyrm on the last co-op floor wins the run for everyone", async () => {
    const t = setup();
    const { as, userId } = await down(t);
    await startRun(as);
    let seed = 1;
    while (!buildFloor(seed, 5, true).enemies.some((e) => e.kind === "wyrm")) seed++;
    await patchFloor(t, { seed, depth: 5 });
    const f = buildFloor(seed, 5, true);
    const wyrm = f.enemies.find((e) => e.kind === "wyrm")!;
    await t.run(async (ctx) => {
      for (const e of await ctx.db.query("cungeonEnemies").collect()) await ctx.db.delete(e._id);
      const floorId = (await ctx.db.query("cungeonFloors").first())!._id;
      await ctx.db.insert("cungeonEnemies", { floorId, kind: "wyrm", x: wyrm.x, y: wyrm.y, hp: 1, maxHp: 40, dice: [4], guard: true });
    });
    const spot = beside(f, wyrm);
    await place(t, userId, spot, { dice: BIG });
    await as.mutation(api.cungeon.move, { x: wyrm.x, y: wyrm.y });
    await fightUntil(as, t, userId, await mine(as, userId), (r) => !r.gone && r.killed);
    const v = await view(as);
    expect(v.run.state).toBe("won");
    expect(v.runs[0]).toMatchObject({ mode: "coop", depth: 5, won: true });
    expect(v.events[0].text).toBe("The cave wyrm is dead. Your party beat the cave!");
  });

  test("in versus the wyrm's death ends it, and the most gold wins", async () => {
    const t = setup();
    const shlok = await down(t);
    const chris = await down(t, "Chris");
    await startRun(shlok.as, "versus");
    let seed = 1;
    while (!buildFloor(seed, 4, true).enemies.some((e) => e.kind === "wyrm")) seed++;
    await patchFloor(t, { seed, depth: 4 });
    const f = buildFloor(seed, 4, true);
    const wyrm = f.enemies.find((e) => e.kind === "wyrm")!;
    await t.run(async (ctx) => {
      for (const e of await ctx.db.query("cungeonEnemies").collect()) await ctx.db.delete(e._id);
      const floorId = (await ctx.db.query("cungeonFloors").first())!._id;
      await ctx.db.insert("cungeonEnemies", {
        floorId,
        kind: "wyrm",
        x: wyrm.x,
        y: wyrm.y,
        hp: 1,
        maxHp: 40,
        dice: [4],
        guard: true,
        purse: 0,
      });
    });
    await place(t, chris.userId, { x: 1, y: 1 }, { banked: 5000, at: Date.now() });
    await place(t, shlok.userId, beside(f, wyrm), { dice: BIG });
    await shlok.as.mutation(api.cungeon.move, { x: wyrm.x, y: wyrm.y });
    await fightUntil(shlok.as, t, shlok.userId, await mine(shlok.as, shlok.userId), (r) => !r.gone && r.killed);
    const v = await view(shlok.as);
    expect(v.run.state).toBe("over");
    expect(v.runs[0]).toMatchObject({ mode: "versus", winner: chris.userId });
    expect(v.runs[0].players[0]).toMatchObject({ userId: chris.userId, gold: 5000 });
    expect(v.events[0].text).toBe("Chris wins the Versus run with 5000 gold.");
  });

  test("ending a Versus run early names no winner", async () => {
    const t = setup();
    const shlok = await down(t);
    await down(t, "Chris");
    const { v } = await startRun(shlok.as, "versus");
    await place(t, shlok.userId, { x: 1, y: 1 }, { gold: 900 });
    await shlok.as.mutation(api.cungeon.quit, { n: v.floor.n });
    const after = await view(shlok.as);
    expect(after.run.state).toBe("over");
    expect(after.runs[0].winner).toBeNull();
    expect(after.events[0].text).toBe("Shlok ended the run on floor 1.");
  });

  test("ending a run early counts it where it stands, once", async () => {
    const t = setup();
    const { as } = await down(t);
    const { v } = await startRun(as);
    await as.mutation(api.cungeon.quit, { n: v.floor.n });
    await as.mutation(api.cungeon.quit, { n: v.floor.n });
    const after = await view(as);
    expect(after.run.state).toBe("lost");
    expect(after.runs).toHaveLength(1);
    expect(after.enemies).toEqual([]);
  });
});

describe("mugging", () => {
  test("in versus, walking into a rival rolls dice against theirs; the winner hurts the loser and takes gold", async () => {
    const t = setup();
    const shlok = await down(t);
    const chris = await down(t, "Chris");
    const { f } = await startRun(shlok.as, "versus");
    await clearMonsters(t);
    const room = f.rooms.find((r) => r.kind === "quiet")!;
    const spot = { x: room.x, y: room.y };
    const next = [spot, { x: spot.x + 1, y: spot.y }, { x: spot.x - 1, y: spot.y }, { x: spot.x, y: spot.y + 1 }].find(
      (s, i) => i > 0 && f.tiles[s.y * 44 + s.x] === 1,
    )!;
    await place(t, chris.userId, spot, { gold: 100, hp: 50, maxHp: 50, dice: [4] });
    await place(t, shlok.userId, next, { dice: BIG });
    const r = await shlok.as.mutation(api.cungeon.move, { x: spot.x, y: spot.y });
    expect(r).toMatchObject({ mugged: true });
    const [s, c] = [await mine(shlok.as, shlok.userId), await mine(chris.as, chris.userId)];
    expect(s.gold).toBeGreaterThan(0);
    expect(c.gold).toBe(100 - s.gold);
    expect(c.hp).toBeLessThan(50);
    expect((await view(shlok.as)).events[0].text).toMatch(/^Shlok mugged Chris, \d+ vs \d+, for \d+ damage and \d+ gold$/);
    expect((await pushes(t)).at(-1)).toMatchObject({ userId: chris.userId, body: `Shlok mugged you for ${s.gold} gold` });
    const again = await shlok.as.mutation(api.cungeon.move, { x: spot.x, y: spot.y });
    expect(again).toMatchObject({ mugged: false });
    expect((again as { wait?: number }).wait).toBeGreaterThan(0);
  });

  test("a mug that fails hands your gold to the one you tried to rob", async () => {
    const t = setup();
    const shlok = await down(t);
    const chris = await down(t, "Chris");
    const { f } = await startRun(shlok.as, "versus");
    await clearMonsters(t);
    const room = f.rooms.find((r) => r.kind === "quiet")!;
    const spot = { x: room.x, y: room.y };
    const next = [
      { x: spot.x + 1, y: spot.y },
      { x: spot.x - 1, y: spot.y },
      { x: spot.x, y: spot.y + 1 },
    ].find((s) => f.tiles[s.y * 44 + s.x] === 1)!;
    await place(t, chris.userId, spot, { gold: 0, dice: BIG });
    await place(t, shlok.userId, next, { gold: 100, hp: 50, maxHp: 50, dice: [4] });
    await shlok.as.mutation(api.cungeon.move, { x: spot.x, y: spot.y });
    const [s, c] = [await mine(shlok.as, shlok.userId), await mine(chris.as, chris.userId)];
    expect(c.gold).toBeGreaterThan(0);
    expect(s.gold).toBe(100 - c.gold);
    expect((await view(shlok.as)).events[0].text).toMatch(/^Shlok tried to mug Chris and lost, \d+ vs \d+: \d+ damage and \d+ gold$/);
  });

  test("losing a mug with empty pockets still tells them and shakes you", async () => {
    const t = setup();
    const shlok = await down(t);
    const chris = await down(t, "Chris");
    const { f } = await startRun(shlok.as, "versus");
    await clearMonsters(t);
    const room = f.rooms.find((r) => r.kind === "quiet")!;
    const spot = { x: room.x, y: room.y };
    const next = [
      { x: spot.x + 1, y: spot.y },
      { x: spot.x - 1, y: spot.y },
      { x: spot.x, y: spot.y + 1 },
    ].find((s) => f.tiles[s.y * 44 + s.x] === 1)!;
    await place(t, chris.userId, spot, { gold: 0, dice: BIG });
    await place(t, shlok.userId, next, { gold: 0, hp: 50, maxHp: 50, dice: [4] });
    await shlok.as.mutation(api.cungeon.move, { x: spot.x, y: spot.y });
    expect((await pushes(t)).at(-1)).toMatchObject({ userId: chris.userId, body: "Shlok tried to mug you and lost" });
    const robbed = await t.run(
      async (ctx) =>
        (await ctx.db
          .query("cungeonPlayers")
          .withIndex("by_user", (q) => q.eq("userId", shlok.userId))
          .unique())!.robbedAt,
    );
    expect(robbed).toBeGreaterThan(0);
  });

  test("someone who was just robbed can't be mugged again for a while", async () => {
    const t = setup();
    const shlok = await down(t);
    const chris = await down(t, "Chris");
    const { f } = await startRun(shlok.as, "versus");
    await clearMonsters(t);
    const room = f.rooms.find((r) => r.kind === "quiet")!;
    const spot = { x: room.x, y: room.y };
    const next = [
      { x: spot.x + 1, y: spot.y },
      { x: spot.x - 1, y: spot.y },
      { x: spot.x, y: spot.y + 1 },
    ].find((s) => f.tiles[s.y * 44 + s.x] === 1)!;
    await place(t, chris.userId, spot, { gold: 100, robbedAt: Date.now() });
    await place(t, shlok.userId, next, { dice: BIG });
    const r = await shlok.as.mutation(api.cungeon.move, { x: spot.x, y: spot.y });
    expect(r).toMatchObject({ mugged: false });
    expect((r as { shaken?: number }).shaken).toBeGreaterThan(0);
    expect((await mine(chris.as, chris.userId)).gold).toBe(100);
  });

  test("camp is safe, and in co-op walking into a teammate does nothing", async () => {
    const t = setup();
    const shlok = await down(t);
    const chris = await down(t, "Chris");
    const { f } = await startRun(shlok.as, "versus");
    await clearMonsters(t);
    const [a, b] = campSpots(f);
    await place(t, chris.userId, a, { gold: 100 });
    await place(t, shlok.userId, b);
    expect(await shlok.as.mutation(api.cungeon.move, { x: a.x, y: a.y })).toMatchObject({ mugged: false });
    expect((await mine(chris.as, chris.userId)).gold).toBe(100);
  });
});
