import { describe, expect, test } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { setup, signedIn } from "../test.setup";
import { ENEMIES, START_DICE, adjacent, buildFloor, campSpots, plan, roomAt, type Spot } from "./engine";

type T = ReturnType<typeof setup>;

async function down(t: T, name = "Shlok") {
  const p = await signedIn(t, name);
  await p.as.mutation(api.cungeon.enter, {});
  return p;
}

const view = async (as: Awaited<ReturnType<typeof signedIn>>["as"]) => (await as.query(api.cungeon.view, {}))!;
const mine = async (as: Awaited<ReturnType<typeof signedIn>>["as"], userId: Id<"users">) =>
  (await view(as)).players.find((p) => p.userId === userId)!;

async function place(t: T, userId: Id<"users">, at: Spot, patch: Record<string, unknown> = {}) {
  await t.run(async (ctx) => {
    const p = (await ctx.db
      .query("cungeonPlayers")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique())!;
    await ctx.db.patch(p._id, { x: at.x, y: at.y, ...patch });
  });
}

function besideOnce(f: ReturnType<typeof buildFloor>, foe: Spot, others: Spot[]) {
  const from = campSpots(f)[0];
  const walk = plan(f, from, foe, [...f.chests, f.fire], others)!;
  return walk.path.length > 1 ? walk.path[walk.path.length - 2] : from;
}

describe("cungeon", () => {
  test("coming down makes the cave once, stocked from its seed, and puts you at camp", async () => {
    const t = setup();
    const { as, userId } = await down(t);
    await as.mutation(api.cungeon.enter, {});
    const v = await view(as);
    const f = buildFloor(v.floor.seed);
    expect(v.floor.n).toBe(1);
    expect(v.enemies.map(({ kind, x, y }) => ({ kind, x, y }))).toEqual(f.enemies);
    expect(v.chests.map(({ x, y }) => ({ x, y }))).toEqual(f.chests);
    expect(v.players).toHaveLength(1);
    const me = v.players[0];
    expect(me.userId).toBe(userId);
    expect(roomAt(me.x, me.y)).toBe(f.start);
    expect(me).toMatchObject({ hp: 10, maxHp: 10, dice: START_DICE, gold: 0, seen: [f.start] });
    expect(v.events.map((e) => e.text)).toEqual(["Shlok came down into the cave"]);

    const chris = await down(t, "Chris");
    const both = await view(chris.as);
    expect(both.players).toHaveLength(2);
    expect(both.floor.id).toBe(v.floor.id);
  });

  test("signed out sees nothing", async () => {
    const t = setup();
    await down(t);
    expect(await t.query(api.cungeon.view, {})).toBeNull();
  });

  test("walking records the path for everyone to animate and lights up the rooms passed through", async () => {
    const t = setup();
    const { as, userId } = await down(t);
    const f = buildFloor((await view(as)).floor.seed);
    const target = f.rooms.find((r) => r.kind === "quiet")!;
    const before = await mine(as, userId);
    await as.mutation(api.cungeon.move, { x: target.x, y: target.y });
    const after = await mine(as, userId);
    expect([after.x, after.y]).toEqual([target.x, target.y]);
    expect(after.path.slice(0, 2)).toEqual([before.x, before.y]);
    expect(after.path.slice(-2)).toEqual([target.x, target.y]);
    expect(after.moves).toBe(before.moves + 1);
    expect(after.seen).toContain(target.id);
    await expect(as.mutation(api.cungeon.move, { x: 0, y: 0 })).rejects.toThrow("You can't get there.");
  });

  test("tapping a monster starts a fight you have to finish or run from", async () => {
    const t = setup();
    const { as, userId } = await down(t);
    const v = await view(as);
    const foe = v.enemies.find((e) => e.kind !== "troll")!;
    const r = await as.mutation(api.cungeon.move, { x: foe.x, y: foe.y });
    expect(r.engaged).toBe(foe.id);
    const me = await mine(as, userId);
    expect(me.fighting).toBe(foe.id);
    expect(adjacent(me, foe)).toBe(true);
    await expect(as.mutation(api.cungeon.move, { x: me.x, y: me.y })).rejects.toThrow("Fight it or run.");

    let rounds = 0;
    for (;;) {
      await place(t, userId, me, { hp: 99 });
      const res = await as.mutation(api.cungeon.fight, {});
      rounds++;
      if (res.gone) throw new Error("the monster vanished");
      if (res.killed) {
        expect(res.loot).toBeGreaterThanOrEqual(ENEMIES[foe.kind].gold[0]);
        break;
      }
    }
    const after = await view(as);
    expect(after.enemies.find((e) => e.id === foe.id)).toBeUndefined();
    const meAfter = after.players[0];
    expect(meAfter.fighting).toBeNull();
    expect(meAfter.gold).toBeGreaterThan(0);
    expect(after.events.filter((e) => e.kind === "roll")).toHaveLength(Math.min(rounds, 16 - 2));
    expect(after.events[0].text).toMatch(/^Shlok slew the /);
    expect(after.events.find((e) => e.kind === "roll")!.mine).toHaveLength(2);
  });

  test("losing a fight knocks you out: your gold drops where you fell and you start over at camp", async () => {
    const t = setup();
    const { as, userId } = await down(t);
    const v = await view(as);
    const f = buildFloor(v.floor.seed);
    const troll = v.enemies.find((e) => e.kind === "troll")!;
    const spot = besideOnce(f, troll, []);
    const beside = plan(f, spot, troll, [...f.chests, f.fire], [troll])!.path.at(-1) ?? spot;
    await place(t, userId, beside, { fighting: troll.id, hp: 1, gold: 40, dice: [4], luck: 2 });
    for (let i = 0; ; i++) {
      expect(i, "a d4 loses to two d8s soon enough").toBeLessThan(100);
      const res = await as.mutation(api.cungeon.fight, {});
      if (!res.gone && res.down) break;
    }
    const after = await view(as);
    const me = after.players[0];
    expect(roomAt(me.x, me.y)).toBe(f.start);
    expect(me).toMatchObject({ hp: 10, dice: START_DICE, luck: 0, gold: 0, fighting: null });
    expect(after.piles).toEqual([expect.objectContaining({ x: beside.x, y: beside.y, gold: 40 })]);
    expect(after.events[0].text).toBe("Shlok was knocked out by a cave troll and dropped 40 gold");

    const chris = await down(t, "Chris");
    await t.run(async (ctx) => {
      for (const e of await ctx.db.query("cungeonEnemies").collect()) await ctx.db.delete(e._id);
    });
    await chris.as.mutation(api.cungeon.move, { x: beside.x, y: beside.y });
    expect(await mine(chris.as, chris.userId)).toMatchObject({ x: beside.x, y: beside.y, gold: 40 });
    const scooped = await view(chris.as);
    expect(scooped.piles).toEqual([]);
    expect(scooped.events[0].text).toBe("Chris scooped up 40 gold");
  });

  test("running puts you back where you came from, a step away", async () => {
    const t = setup();
    const { as, userId } = await down(t);
    const foe = (await view(as)).enemies.find((e) => e.kind !== "troll")!;
    await as.mutation(api.cungeon.move, { x: foe.x, y: foe.y });
    const engaged = await mine(as, userId);
    await place(t, userId, engaged, { hp: 50 });
    await as.mutation(api.cungeon.run, {});
    const after = await mine(as, userId);
    expect(after.fighting).toBeNull();
    expect(adjacent(after, engaged)).toBe(true);
    expect(after.hp === 50 || after.hp === 49).toBe(true);
    expect((await view(as)).events[0].kind).toBe("flee");
  });

  test("a chest pays out on your roll, then makes you pick one of three boons", async () => {
    const t = setup();
    const { as, userId } = await down(t);
    const v = await view(as);
    const f = buildFloor(v.floor.seed);
    const chest = v.chests[0];
    const near = besideOnce(f, chest, []);
    await place(t, userId, near);
    await t.run(async (ctx) => {
      for (const e of await ctx.db.query("cungeonEnemies").collect()) await ctx.db.delete(e._id);
    });
    await as.mutation(api.cungeon.move, { x: chest.x, y: chest.y });
    const after = await view(as);
    const me = after.players[0];
    expect(after.chests.find((c) => c.id === chest.id)!.opened).toBe(true);
    expect(me.gold).toBeGreaterThanOrEqual(4);
    expect(me.offer).toHaveLength(3);
    expect(after.events[0]).toMatchObject({ kind: "chest", amount: me.gold });
    await expect(as.mutation(api.cungeon.move, { x: me.x, y: me.y })).rejects.toThrow("Pick a boon first.");

    await as.mutation(api.cungeon.pick, { boon: "nope" });
    expect((await mine(as, userId)).offer).toHaveLength(3);
    const boon = me.offer.includes("die") ? "die" : me.offer[0];
    await as.mutation(api.cungeon.pick, { boon });
    const picked = await mine(as, userId);
    expect(picked.offer).toEqual([]);
    if (boon === "die") expect(picked.dice).toEqual([6, 6, 6]);

    const gold = picked.gold;
    await as.mutation(api.cungeon.move, { x: chest.x, y: chest.y });
    expect((await mine(as, userId)).gold, "an open chest pays once").toBe(gold);
  });

  test("reaching the stairs banks your haul and sends you back up with a fresh kit", async () => {
    const t = setup();
    const { as, userId } = await down(t);
    const v = await view(as);
    const f = buildFloor(v.floor.seed);
    await t.run(async (ctx) => {
      for (const e of await ctx.db.query("cungeonEnemies").collect()) await ctx.db.delete(e._id);
    });
    await place(t, userId, campSpots(f)[0], { gold: 77, dice: [8, 8, 6] });
    await as.mutation(api.cungeon.move, { x: f.stairs.x, y: f.stairs.y });
    const me = await mine(as, userId);
    expect(me).toMatchObject({ gold: 0, banked: 77, best: 77, dice: START_DICE });
    expect(roomAt(me.x, me.y)).toBe(f.start);
    expect(me.path.slice(-2)).toEqual([f.stairs.x, f.stairs.y]);
    expect((await view(as)).events[0].text).toBe("Shlok escaped down the stairs with 77 gold");
  });

  test("stealing a kill pushes whoever was fighting it", async () => {
    const t = setup();
    const shlok = await down(t);
    const chris = await down(t, "Chris");
    const foe = (await view(shlok.as)).enemies.find((e) => e.kind !== "troll")!;
    await shlok.as.mutation(api.cungeon.move, { x: foe.x, y: foe.y });
    const spot = await mine(shlok.as, shlok.userId);
    await place(t, chris.userId, spot, { fighting: foe.id });
    for (;;) {
      await place(t, chris.userId, spot, { hp: 99 });
      const r = await chris.as.mutation(api.cungeon.fight, {});
      if (!r.gone && r.killed) break;
    }
    expect((await mine(shlok.as, shlok.userId)).fighting).toBeNull();
    const pushes = await t.run(async (ctx) =>
      (await ctx.db.system.query("_scheduled_functions").collect()).filter((j) => j.name.startsWith("push")).map((j) => j.args[0]),
    );
    expect(pushes).toEqual([
      expect.objectContaining({
        userId: shlok.userId,
        url: "/cungeon",
        body: expect.stringMatching(/^Chris stole your .* kill for \d+ gold$/),
      }),
    ]);
  });

  test("a fresh cave is made once even if two people ask, and everyone goes back to camp", async () => {
    const t = setup();
    const shlok = await down(t);
    const chris = await down(t, "Chris");
    const v = await view(shlok.as);
    const quiet = buildFloor(v.floor.seed).rooms.find((r) => r.kind === "quiet")!;
    await shlok.as.mutation(api.cungeon.move, { x: quiet.x, y: quiet.y });
    await shlok.as.mutation(api.cungeon.newFloor, { n: 1 });
    await chris.as.mutation(api.cungeon.newFloor, { n: 1 });
    const after = await view(chris.as);
    expect(after.floor.n).toBe(2);
    const f = buildFloor(after.floor.seed);
    expect(after.enemies).toHaveLength(f.enemies.length);
    for (const p of after.players) {
      expect(roomAt(p.x, p.y)).toBe(f.start);
      expect(p.seen).toEqual([f.start]);
    }
    expect(after.events.map((e) => e.text)).toEqual(["Shlok opened a fresh cave"]);
  });
});
