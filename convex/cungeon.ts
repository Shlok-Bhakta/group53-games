import { v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { requireUser } from "./lib/seats";
import { displayName } from "./lib/people";
import { notify } from "./notify";
import {
  BOONS,
  ENEMIES,
  ESCAPE_ON,
  adjacent,
  applyBoon,
  buildFloor,
  campSpots,
  chestGold,
  clash,
  freshKit,
  lootOf,
  offerBoons,
  plan,
  randomSeed,
  rollDice,
  roomAt,
  type Boon,
  type EnemyKind,
  type Floor,
  type Kit,
  type Spot,
} from "./cungeon/engine";

const HUB = "hub";
const EVENTS_SHOWN = 16;
const PATH = "/cungeon";

const floors = new Map<number, Floor>();
function floorOf(seed: number) {
  let f = floors.get(seed);
  if (!f) {
    f = buildFloor(seed);
    if (floors.size > 8) floors.clear();
    floors.set(seed, f);
  }
  return f;
}

async function hub(ctx: QueryCtx) {
  return await ctx.db
    .query("cungeonFloors")
    .withIndex("by_key", (q) => q.eq("key", HUB))
    .unique();
}

async function stock(ctx: MutationCtx, floorId: Id<"cungeonFloors">, f: Floor) {
  for (const e of f.enemies) await ctx.db.insert("cungeonEnemies", { floorId, kind: e.kind, x: e.x, y: e.y, hp: ENEMIES[e.kind].hp });
  for (const c of f.chests) await ctx.db.insert("cungeonChests", { floorId, x: c.x, y: c.y });
}

async function ensureHub(ctx: MutationCtx) {
  const existing = await hub(ctx);
  if (existing) return existing;
  const seed = randomSeed(Math.random);
  const id = await ctx.db.insert("cungeonFloors", { key: HUB, seed, n: 1, at: Date.now() });
  await stock(ctx, id, floorOf(seed));
  return (await ctx.db.get(id))!;
}

const rowsOf = async <T extends "cungeonEnemies" | "cungeonChests" | "cungeonPiles" | "cungeonPlayers" | "cungeonEvents">(
  ctx: QueryCtx,
  table: T,
  floorId: Id<"cungeonFloors">,
) =>
  (await ctx.db
    .query(table)
    .withIndex("by_floor", (q) => q.eq("floorId", floorId as never))
    .collect()) as Doc<T>[];

const kitOf = (p: Doc<"cungeonPlayers">): Kit => ({ dice: p.dice, hp: p.hp, maxHp: p.maxHp, luck: p.luck, greed: p.greed, edge: p.edge });

function campSpot(f: Floor, taken: number) {
  const spots = campSpots(f);
  return spots[taken % spots.length];
}

const flat = (spots: Spot[]) => spots.flatMap((s) => [s.x, s.y]);

async function event(
  ctx: MutationCtx,
  p: Doc<"cungeonPlayers">,
  e: { kind: string; text: string; x?: number; y?: number; mine?: number[]; theirs?: number[]; amount?: number },
) {
  await ctx.db.insert("cungeonEvents", { floorId: p.floorId, userId: p.userId, x: e.x ?? p.x, y: e.y ?? p.y, ...e });
}

async function me(ctx: MutationCtx) {
  const userId = await requireUser(ctx);
  const floor = await ensureHub(ctx);
  const p = await ctx.db
    .query("cungeonPlayers")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
  if (!p) throw new Error("Come down into the cave first.");
  return { userId, floor, p, f: floorOf(floor.seed) };
}

export const view = query({
  args: {},
  handler: async (ctx) => {
    if ((await getAuthUserId(ctx)) === null) return null;
    const floor = await hub(ctx);
    if (!floor) return null;
    const [enemies, chests, piles, players, events] = await Promise.all([
      rowsOf(ctx, "cungeonEnemies", floor._id),
      rowsOf(ctx, "cungeonChests", floor._id),
      rowsOf(ctx, "cungeonPiles", floor._id),
      rowsOf(ctx, "cungeonPlayers", floor._id),
      ctx.db
        .query("cungeonEvents")
        .withIndex("by_floor", (q) => q.eq("floorId", floor._id))
        .order("desc")
        .take(EVENTS_SHOWN),
    ]);
    return {
      floor: { id: floor._id, seed: floor.seed, n: floor.n },
      enemies: enemies.map((e) => ({ id: e._id, kind: e.kind as EnemyKind, x: e.x, y: e.y, hp: e.hp })),
      chests: chests.map((c) => ({ id: c._id, x: c.x, y: c.y, opened: !!c.openedBy })),
      piles: piles.map((g) => ({ id: g._id, x: g.x, y: g.y, gold: g.gold })),
      players: players.map((p) => ({
        userId: p.userId,
        x: p.x,
        y: p.y,
        path: p.path,
        moves: p.moves,
        hp: p.hp,
        maxHp: p.maxHp,
        dice: p.dice,
        luck: p.luck,
        greed: p.greed,
        edge: p.edge,
        gold: p.gold,
        banked: p.banked,
        best: p.best,
        seen: p.seen,
        fighting: p.fighting ?? null,
        offer: (p.offer ?? []) as Boon[],
        at: p.at,
      })),
      events: events.map((e) => ({
        id: e._id,
        at: e._creationTime,
        userId: e.userId,
        kind: e.kind,
        text: e.text,
        x: e.x,
        y: e.y,
        mine: e.mine ?? null,
        theirs: e.theirs ?? null,
        amount: e.amount ?? null,
      })),
    };
  },
});

export const enter = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUser(ctx);
    const floor = await ensureHub(ctx);
    const f = floorOf(floor.seed);
    const p = await ctx.db
      .query("cungeonPlayers")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();
    if (p && p.floorId === floor._id) return;
    const here = await rowsOf(ctx, "cungeonPlayers", floor._id);
    const spot = campSpot(f, here.length);
    const placed = {
      floorId: floor._id,
      x: spot.x,
      y: spot.y,
      path: [spot.x, spot.y],
      seen: [f.start],
      fighting: undefined,
      back: undefined,
    };
    if (p) {
      await ctx.db.patch(p._id, { ...placed, moves: p.moves + 1, at: Date.now() });
      return;
    }
    const kit = freshKit();
    await ctx.db.insert("cungeonPlayers", {
      userId,
      ...placed,
      moves: 0,
      ...kit,
      gold: 0,
      banked: 0,
      best: 0,
      at: Date.now(),
    });
    await ctx.db.insert("cungeonEvents", {
      floorId: floor._id,
      userId,
      kind: "arrive",
      text: `${await displayName(ctx, userId)} came down into the cave`,
      x: spot.x,
      y: spot.y,
    });
  },
});

async function knockedOut(ctx: MutationCtx, p: Doc<"cungeonPlayers">, f: Floor, by: string) {
  if (p.gold > 0) await ctx.db.insert("cungeonPiles", { floorId: p.floorId, x: p.x, y: p.y, gold: p.gold });
  const spot = campSpot(f, p.moves);
  await event(ctx, p, {
    kind: "down",
    text: `${await displayName(ctx, p.userId)} was knocked out by ${by}${p.gold > 0 ? ` and dropped ${p.gold} gold` : ""}`,
    amount: p.gold,
  });
  await ctx.db.patch(p._id, {
    ...freshKit(),
    gold: 0,
    x: spot.x,
    y: spot.y,
    path: [spot.x, spot.y],
    moves: p.moves + 1,
    fighting: undefined,
    back: undefined,
    offer: undefined,
    at: Date.now(),
  });
}

export const move = mutation({
  args: { x: v.number(), y: v.number() },
  handler: async (ctx, { x, y }) => {
    const { floor, p, f } = await me(ctx);
    if (p.fighting && (await ctx.db.get(p.fighting))) throw new Error("Fight it or run.");
    if (p.offer?.length) throw new Error("Pick a boon first.");
    const [enemies, chests, piles] = await Promise.all([
      rowsOf(ctx, "cungeonEnemies", floor._id),
      rowsOf(ctx, "cungeonChests", floor._id),
      rowsOf(ctx, "cungeonPiles", floor._id),
    ]);
    const walk = plan(f, p, { x, y }, [...chests, f.fire], enemies);
    if (!walk) throw new Error("You can't get there.");
    const end = walk.path.at(-1) ?? { x: p.x, y: p.y };
    const before = walk.path.length > 1 ? walk.path[walk.path.length - 2] : { x: p.x, y: p.y };
    const seen = new Set(p.seen);
    for (const s of walk.path) seen.add(roomAt(s.x, s.y));
    let gold = p.gold;
    const stepped = new Set(walk.path.map((s) => `${s.x},${s.y}`));
    for (const pile of piles)
      if (stepped.has(`${pile.x},${pile.y}`)) {
        gold += pile.gold;
        await ctx.db.delete(pile._id);
        await event(ctx, p, {
          kind: "loot",
          text: `${await displayName(ctx, p.userId)} scooped up ${pile.gold} gold`,
          x: pile.x,
          y: pile.y,
          amount: pile.gold,
        });
      }
    const foe = walk.engaged === null ? null : enemies[walk.engaged];
    let patch: Partial<Doc<"cungeonPlayers">> = {
      x: end.x,
      y: end.y,
      path: flat([{ x: p.x, y: p.y }, ...walk.path]),
      moves: p.moves + 1,
      seen: [...seen],
      gold,
      fighting: foe?._id,
      back: foe ? before : undefined,
      at: Date.now(),
    };
    if (!foe && roomAt(end.x, end.y) === f.start) patch.hp = p.maxHp;
    const chest = !foe && chests.find((c) => c.x === x && c.y === y && !c.openedBy && adjacent(c, end));
    if (chest) {
      const faces = rollDice(Math.random, p.dice, p.luck);
      const found = chestGold(faces, p.greed);
      await ctx.db.patch(chest._id, { openedBy: p.userId });
      patch = { ...patch, gold: gold + found, offer: offerBoons(Math.random, kitOf(p)) };
      await event(ctx, p, {
        kind: "chest",
        text: `${await displayName(ctx, p.userId)} rolled ${faces.join(" + ")} on a chest for ${found} gold`,
        x: chest.x,
        y: chest.y,
        mine: faces,
        amount: found,
      });
    }
    if (!foe && end.x === f.stairs.x && end.y === f.stairs.y && x === f.stairs.x && y === f.stairs.y) {
      const haul = patch.gold ?? gold;
      const spot = campSpot(f, p.moves);
      await event(ctx, p, {
        kind: "escape",
        text: `${await displayName(ctx, p.userId)} escaped down the stairs with ${haul} gold`,
        amount: haul,
      });
      patch = {
        ...patch,
        ...freshKit(),
        gold: 0,
        banked: p.banked + haul,
        best: Math.max(p.best, haul),
        x: spot.x,
        y: spot.y,
        seen: [f.start],
        offer: undefined,
      };
    }
    await ctx.db.patch(p._id, patch);
    return { engaged: foe?._id ?? null, steps: walk.path.length };
  },
});

export const fight = mutation({
  args: {},
  handler: async (ctx) => {
    const { p, f } = await me(ctx);
    const foe = p.fighting ? await ctx.db.get(p.fighting) : null;
    if (!foe) {
      if (p.fighting) await ctx.db.patch(p._id, { fighting: undefined, back: undefined });
      return { gone: true as const };
    }
    if (!adjacent(foe, p)) throw new Error("It's out of reach.");
    const kind = foe.kind as EnemyKind;
    const round = clash(Math.random, kitOf(p), ENEMIES[kind].dice);
    const name = await displayName(ctx, p.userId);
    const foeName = ENEMIES[kind].name.toLowerCase();
    const hp = foe.hp - round.toThem;
    const verdict =
      round.toThem > 0
        ? `hit the ${foeName} for ${round.toThem}`
        : round.toMe > 0
          ? `took ${round.toMe} from the ${foeName}`
          : `clashed with the ${foeName}`;
    await event(ctx, p, {
      kind: "roll",
      text: `${name} rolled ${round.myTotal} vs ${round.theirTotal} and ${verdict}`,
      x: foe.x,
      y: foe.y,
      mine: round.mine,
      theirs: round.theirs,
      amount: round.toThem || -round.toMe,
    });
    if (hp <= 0) {
      const loot = lootOf(Math.random, kind, p.greed);
      await ctx.db.delete(foe._id);
      await ctx.db.patch(p._id, { gold: p.gold + loot, fighting: undefined, back: undefined, at: Date.now() });
      await event(ctx, p, { kind: "kill", text: `${name} slew the ${foeName} for ${loot} gold`, x: foe.x, y: foe.y, amount: loot });
      for (const other of await rowsOf(ctx, "cungeonPlayers", p.floorId))
        if (other.fighting === foe._id && other.userId !== p.userId) {
          await ctx.db.patch(other._id, { fighting: undefined, back: undefined });
          await notify(ctx, other.userId, {
            title: "Cungeon Drawler",
            body: `${name} stole your ${foeName} kill for ${loot} gold`,
            url: PATH,
            tag: "cungeon",
          });
        }
      return { gone: false as const, round, killed: true, loot };
    }
    await ctx.db.patch(foe._id, { hp });
    const left = p.hp - round.toMe;
    if (left <= 0) {
      await knockedOut(ctx, p, f, `a ${foeName}`);
      return { gone: false as const, round, killed: false, down: true };
    }
    await ctx.db.patch(p._id, { hp: left, at: Date.now() });
    return { gone: false as const, round, killed: false, down: false };
  },
});

export const run = mutation({
  args: {},
  handler: async (ctx) => {
    const { p, f } = await me(ctx);
    if (!p.fighting) return { escaped: true, roll: 0 };
    const foe = await ctx.db.get(p.fighting);
    const [roll] = rollDice(Math.random, [6], p.luck);
    const escaped = roll >= ESCAPE_ON;
    const back = p.back ?? { x: p.x, y: p.y };
    const name = await displayName(ctx, p.userId);
    const foeName = foe ? ENEMIES[foe.kind as EnemyKind].name.toLowerCase() : "nothing";
    await event(ctx, p, {
      kind: "flee",
      text: escaped
        ? `${name} rolled a ${roll} and got away from the ${foeName}`
        : `${name} rolled a ${roll} and got clipped running from the ${foeName}`,
      mine: [roll],
    });
    if (!escaped && p.hp - 1 <= 0) {
      await knockedOut(ctx, p, f, `a ${foeName}`);
      return { escaped, roll };
    }
    await ctx.db.patch(p._id, {
      x: back.x,
      y: back.y,
      path: [p.x, p.y, back.x, back.y],
      moves: p.moves + 1,
      hp: escaped ? p.hp : p.hp - 1,
      fighting: undefined,
      back: undefined,
      at: Date.now(),
    });
    return { escaped, roll };
  },
});

export const pick = mutation({
  args: { boon: v.string() },
  handler: async (ctx, { boon }) => {
    const { p } = await me(ctx);
    if (!p.offer?.includes(boon)) return;
    const kit = applyBoon(kitOf(p), boon as Boon);
    await ctx.db.patch(p._id, { ...kit, offer: undefined, at: Date.now() });
    await event(ctx, p, { kind: "boon", text: `${await displayName(ctx, p.userId)} took ${BOONS[boon as Boon].name}` });
  },
});

export const newFloor = mutation({
  args: { n: v.number() },
  handler: async (ctx, { n }) => {
    const userId = await requireUser(ctx);
    const floor = await ensureHub(ctx);
    if (floor.n !== n) return;
    for (const table of ["cungeonEnemies", "cungeonChests", "cungeonPiles", "cungeonEvents"] as const)
      for (const row of await rowsOf(ctx, table, floor._id)) await ctx.db.delete(row._id);
    const seed = randomSeed(Math.random);
    await ctx.db.patch(floor._id, { seed, n: n + 1, at: Date.now() });
    const f = floorOf(seed);
    await stock(ctx, floor._id, f);
    const players = await rowsOf(ctx, "cungeonPlayers", floor._id);
    for (const [i, p] of players.entries()) {
      const spot = campSpot(f, i);
      await ctx.db.patch(p._id, {
        x: spot.x,
        y: spot.y,
        path: [spot.x, spot.y],
        moves: p.moves + 1,
        seen: [f.start],
        fighting: undefined,
        back: undefined,
      });
    }
    await ctx.db.insert("cungeonEvents", {
      floorId: floor._id,
      userId,
      kind: "floor",
      text: `${await displayName(ctx, userId)} opened a fresh cave`,
      x: f.rooms[f.start].x,
      y: f.rooms[f.start].y,
    });
  },
});
