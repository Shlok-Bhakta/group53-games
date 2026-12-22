import { ConvexError, v } from "convex/values";
import { getAuthUserId } from "@convex-dev/auth/server";
import { internalMutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { mutation } from "./lib/refusals";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { requireUser } from "./lib/seats";
import { displayName } from "./lib/people";
import { notify } from "./notify";
import {
  BOMB_DAMAGE,
  ENEMIES,
  ESCAPE_ON,
  ITEMS,
  MODES,
  MODS,
  MUG_STEAL,
  POTION_HEAL,
  adjacent,
  applyItem,
  buildFloor,
  campSpots,
  canTake,
  cantBuy,
  chestGold,
  clash,
  duel,
  foeStats,
  freshKit,
  hasWyrm,
  isFinal,
  isItem,
  isMode,
  lootOf,
  offerItems,
  plan,
  randomSeed,
  rollDice,
  roomAt,
  stockOf,
  withGreed,
  type EnemyKind,
  type Floor,
  type Kit,
  type Mode,
  type Spot,
} from "./cungeon/engine";

const HUB = "hub";
const EVENTS_SHOWN = 16;
const RUNS_SHOWN = 6;
const PATH = "/cungeon";
const TITLE = "Cungeon Drawler";
const STAIRS_WAIT_MS = 30_000;
const IDLE_MS = 3 * 60_000;
const MUG_COOLDOWN_MS = 20_000;
const GOBLIN_STEAL = 5;

type State = "camp" | "on" | "won" | "lost" | "over";
type Hub = Doc<"cungeonFloors">;

const fail = (message: string): never => {
  throw new ConvexError(message);
};

const stateOf = (floor: Hub): State => (floor.state as State | undefined) ?? "camp";
const modeOf = (floor: Hub): Mode => (floor.mode && isMode(floor.mode) ? floor.mode : "coop");
const depthOf = (floor: Hub) => floor.depth ?? 1;
const wyrmOn = (floor: Hub) => stateOf(floor) !== "camp" && hasWyrm(modeOf(floor), depthOf(floor));

const floors = new Map<string, Floor>();
function floorOf(floor: Pick<Hub, "seed" | "depth" | "mode" | "state">) {
  const live = floor.state !== undefined && floor.state !== "camp";
  const depth = live ? (floor.depth ?? 1) : 1;
  const wyrm = live && hasWyrm(floor.mode && isMode(floor.mode) ? floor.mode : "coop", depth);
  const key = `${floor.seed}:${depth}:${wyrm}`;
  let f = floors.get(key);
  if (!f) {
    f = buildFloor(floor.seed, depth, wyrm);
    if (floors.size > 8) floors.clear();
    floors.set(key, f);
  }
  return f;
}

async function hub(ctx: QueryCtx) {
  return await ctx.db
    .query("cungeonFloors")
    .withIndex("by_key", (q) => q.eq("key", HUB))
    .unique();
}

async function ensureHub(ctx: MutationCtx) {
  const existing = await hub(ctx);
  if (existing) return existing;
  const id = await ctx.db.insert("cungeonFloors", { key: HUB, seed: randomSeed(Math.random), n: 1, at: Date.now(), state: "camp" });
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

async function stock(ctx: MutationCtx, floorId: Id<"cungeonFloors">, f: Floor, party: number) {
  for (const e of f.enemies) {
    const s = foeStats(e.kind, f.depth, e.elite, party, f.mod);
    await ctx.db.insert("cungeonEnemies", {
      floorId,
      kind: e.kind,
      x: e.x,
      y: e.y,
      hp: s.hp,
      maxHp: s.hp,
      dice: s.dice,
      fury: s.fury,
      elite: e.elite || undefined,
      guard: e.kind === f.guardian && roomAt(e.x, e.y) === roomAt(f.stairs.x, f.stairs.y) ? true : undefined,
    });
  }
  for (const c of f.chests) await ctx.db.insert("cungeonChests", { floorId, x: c.x, y: c.y });
}

async function wipe(ctx: MutationCtx, floorId: Id<"cungeonFloors">) {
  for (const table of ["cungeonEnemies", "cungeonChests", "cungeonPiles", "cungeonEvents"] as const)
    for (const row of await rowsOf(ctx, table, floorId)) await ctx.db.delete(row._id);
}

const kitOf = (p: Doc<"cungeonPlayers">): Kit => ({
  dice: p.dice,
  hp: p.hp,
  maxHp: p.maxHp,
  luck: p.luck,
  greed: p.greed,
  edge: p.edge,
  items: (p.items ?? []).filter(isItem),
  bag: (p.bag ?? []).filter(isItem),
});

const foeOf = (e: Doc<"cungeonEnemies">) => {
  const kind = e.kind as EnemyKind;
  return { kind, dice: e.dice ?? [...ENEMIES[kind].dice], hp: e.hp, maxHp: e.maxHp ?? ENEMIES[kind].hp, fury: e.fury ?? 0 };
};

const foeName = (e: Pick<Doc<"cungeonEnemies">, "kind" | "elite">) =>
  `${e.elite ? "elite " : ""}${ENEMIES[e.kind as EnemyKind].name.toLowerCase()}`;

function campSpot(f: Floor, taken: number) {
  const spots = campSpots(f);
  return spots[taken % spots.length];
}

const article = (word: string) => (/^[aeiou]/i.test(word) ? "an" : "a");
const flat = (spots: Spot[]) => spots.flatMap((s) => [s.x, s.y]);
const active = (p: Doc<"cungeonPlayers">, now: number) => now - p.at < IDLE_MS;

function seenAtStart(f: Floor, kit: Pick<Kit, "items">) {
  const seen = [f.start];
  if (kit.items.includes("lantern")) seen.push(roomAt(f.stairs.x, f.stairs.y));
  return seen;
}

async function event(
  ctx: MutationCtx,
  p: Pick<Doc<"cungeonPlayers">, "floorId" | "userId" | "x" | "y">,
  e: { kind: string; text: string; x?: number; y?: number; mine?: number[]; theirs?: number[]; totals?: number[]; amount?: number },
) {
  await ctx.db.insert("cungeonEvents", { floorId: p.floorId, userId: p.userId, x: e.x ?? p.x, y: e.y ?? p.y, ...e });
}

const onFloor = { n: v.optional(v.number()) };

async function me(ctx: MutationCtx, seen?: number) {
  const userId = await requireUser(ctx);
  const floor = await ensureHub(ctx);
  if (seen !== undefined && seen !== floor.n) return fail("You're on a new floor now.");
  const p = await ctx.db
    .query("cungeonPlayers")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
  if (!p) return fail("Come down into the cave first.");
  return { userId, floor, p, f: floorOf(floor), on: stateOf(floor) === "on" };
}

export const view = query({
  args: {},
  handler: async (ctx) => {
    if ((await getAuthUserId(ctx)) === null) return null;
    const floor = await hub(ctx);
    if (!floor) return null;
    const state = stateOf(floor);
    const on = state === "on";
    const [enemies, chests, piles, players, events, runs] = await Promise.all([
      on ? rowsOf(ctx, "cungeonEnemies", floor._id) : [],
      on ? rowsOf(ctx, "cungeonChests", floor._id) : [],
      rowsOf(ctx, "cungeonPiles", floor._id),
      rowsOf(ctx, "cungeonPlayers", floor._id),
      ctx.db
        .query("cungeonEvents")
        .withIndex("by_floor", (q) => q.eq("floorId", floor._id))
        .order("desc")
        .take(EVENTS_SHOWN),
      ctx.db.query("cungeonRuns").order("desc").take(RUNS_SHOWN),
    ]);
    const f = floorOf(floor);
    const mode = modeOf(floor);
    return {
      floor: { id: floor._id, seed: floor.seed, n: floor.n, depth: f.depth, wyrm: wyrmOn(floor) },
      run: {
        state,
        mode,
        floors: MODES[mode].floors,
        mod: on ? f.mod : null,
        startedAt: floor.startedAt ?? null,
        descendAt: on ? (floor.descendAt ?? null) : null,
      },
      shop: on ? stockOf(floor.seed, f.depth) : [],
      enemies: enemies.map((e) => {
        const foe = foeOf(e);
        return {
          id: e._id,
          kind: foe.kind,
          x: e.x,
          y: e.y,
          hp: e.hp,
          maxHp: foe.maxHp,
          dice: foe.dice,
          fury: foe.fury,
          elite: !!e.elite,
          guard: !!e.guard,
        };
      }),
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
        items: (p.items ?? []).filter(isItem),
        bag: (p.bag ?? []).filter(isItem),
        gold: p.gold,
        banked: p.banked,
        best: p.best,
        kills: p.kills ?? 0,
        earned: p.earned ?? 0,
        down: !!p.down,
        below: !!p.below,
        bought: (p.bought ?? []).filter(isItem),
        seen: p.seen,
        fighting: p.fighting ?? null,
        offer: (p.offer ?? []).filter(isItem),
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
        totals: e.totals ?? null,
        amount: e.amount ?? null,
      })),
      runs: runs.map((r) => ({
        id: r._id,
        mode: isMode(r.mode) ? r.mode : ("coop" as Mode),
        depth: r.depth,
        won: r.won,
        winner: r.winner ?? null,
        endedAt: r.endedAt,
        players: r.players,
      })),
    };
  },
});

export const enter = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUser(ctx);
    const floor = await ensureHub(ctx);
    const f = floorOf(floor);
    const p = await ctx.db
      .query("cungeonPlayers")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .unique();
    if (p && p.floorId === floor._id) {
      if (!active(p, Date.now())) await ctx.db.patch(p._id, { at: Date.now() });
      return;
    }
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
    await ctx.db.insert("cungeonPlayers", { userId, ...placed, moves: 0, ...freshKit(), gold: 0, banked: 0, best: 0, at: Date.now() });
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

const freshRun = (f: Floor, spot: Spot, moves: number) => ({
  ...freshKit(),
  x: spot.x,
  y: spot.y,
  path: [spot.x, spot.y],
  moves: moves + 1,
  gold: 0,
  banked: 0,
  kills: 0,
  earned: 0,
  downs: 0,
  down: undefined,
  below: undefined,
  bought: [],
  mugAt: undefined,
  robbedAt: undefined,
  seen: [f.start],
  fighting: undefined,
  back: undefined,
  offer: undefined,
});

export const start = mutation({
  args: { mode: v.string(), n: v.number() },
  handler: async (ctx, { mode, n }) => {
    const userId = await requireUser(ctx);
    const floor = await ensureHub(ctx);
    if (floor.n !== n || stateOf(floor) === "on" || !isMode(mode)) return;
    await wipe(ctx, floor._id);
    const seed = randomSeed(Math.random);
    const next = { seed, n: n + 1, at: Date.now(), mode, state: "on", depth: 1, startedAt: Date.now(), descendAt: undefined };
    await ctx.db.patch(floor._id, next);
    const f = floorOf(next);
    const players = await rowsOf(ctx, "cungeonPlayers", floor._id);
    const now = Date.now();
    await stock(ctx, floor._id, f, Math.max(1, players.filter((p) => active(p, now) || p.userId === userId).length));
    for (const [i, p] of players.entries())
      await ctx.db.patch(p._id, { ...freshRun(f, campSpot(f, i), p.moves), ...(p.userId === userId ? { at: now } : {}) });
    const name = await displayName(ctx, userId);
    const camp = f.rooms[f.start];
    await ctx.db.insert("cungeonEvents", {
      floorId: floor._id,
      userId,
      kind: "start",
      text: `${name} started ${article(MODES[mode].name)} ${MODES[mode].name} run. ${MODES[mode].does}.`,
      x: camp.x,
      y: camp.y,
    });
    for (const p of players)
      if (p.userId !== userId)
        await notify(ctx, p.userId, {
          title: TITLE,
          body: `${name} started ${article(MODES[mode].name)} ${MODES[mode].name} run`,
          url: PATH,
          tag: "cungeon",
        });
  },
});

async function endRun(ctx: MutationCtx, floor: Hub, state: "won" | "lost" | "over", by: Id<"users">, ended = false) {
  if (stateOf(floor) !== "on") return;
  const mode = modeOf(floor);
  const startedAt = floor.startedAt ?? floor.at;
  const players = await rowsOf(ctx, "cungeonPlayers", floor._id);
  const counted = players.filter((p) => p.at >= startedAt || p.userId === by);
  const scored = counted
    .map((p) => ({
      userId: p.userId,
      gold: mode === "versus" ? p.banked + p.gold : (p.earned ?? 0),
      kills: p.kills ?? 0,
      downs: p.downs ?? 0,
    }))
    .sort((a, b) => b.gold - a.gold || b.kills - a.kills);
  const winner = mode === "versus" && !ended ? scored[0]?.userId : undefined;
  await ctx.db.patch(floor._id, { state, descendAt: undefined, at: Date.now() });
  await ctx.db.insert("cungeonRuns", {
    mode,
    depth: depthOf(floor),
    won: state === "won",
    winner,
    startedAt,
    endedAt: Date.now(),
    players: scored,
  });
  const winnerName = winner ? await displayName(ctx, winner) : "";
  const text = ended
    ? `${await displayName(ctx, by)} ended the run on floor ${depthOf(floor)}.`
    : state === "won"
      ? "The cave wyrm is dead. Your party beat the cave!"
      : state === "lost"
        ? `Everyone's down on floor ${depthOf(floor)}. The cave wins this time.`
        : `${winnerName} wins the Versus run with ${scored[0]?.gold ?? 0} gold.`;
  const f = floorOf(floor);
  await ctx.db.insert("cungeonEvents", { floorId: floor._id, userId: by, kind: "end", text, x: f.stairs.x, y: f.stairs.y });
  for (const p of counted) await notify(ctx, p.userId, { title: TITLE, body: text, url: PATH, tag: "cungeon" });
  for (const p of players) await ctx.db.patch(p._id, { fighting: undefined, back: undefined, below: undefined });
}

async function descend(ctx: MutationCtx, floor: Hub) {
  const mode = modeOf(floor);
  const depth = depthOf(floor) + 1;
  await wipe(ctx, floor._id);
  const seed = randomSeed(Math.random);
  const next = { seed, n: floor.n + 1, depth, at: Date.now(), descendAt: undefined };
  await ctx.db.patch(floor._id, next);
  const f = floorOf({ ...floor, ...next });
  const players = await rowsOf(ctx, "cungeonPlayers", floor._id);
  const now = Date.now();
  await stock(ctx, floor._id, f, Math.max(1, players.filter((p) => active(p, now)).length));
  for (const [i, p] of players.entries()) {
    const spot = campSpot(f, i);
    await ctx.db.patch(p._id, {
      x: spot.x,
      y: spot.y,
      path: [spot.x, spot.y],
      moves: p.moves + 1,
      seen: seenAtStart(f, kitOf(p)),
      hp: p.down ? Math.ceil(p.maxHp / 3) : p.hp,
      down: undefined,
      below: undefined,
      bought: [],
      fighting: undefined,
      back: undefined,
    });
  }
  const camp = f.rooms[f.start];
  const last = isFinal(mode, depth);
  const mod = f.mod ? ` ${MODS[f.mod].name}: ${MODS[f.mod].does.toLowerCase()}.` : "";
  if (players.length === 0) return;
  await ctx.db.insert("cungeonEvents", {
    floorId: floor._id,
    userId: players[0].userId,
    kind: "floor",
    text: `${last ? "The last floor. The cave wyrm waits by the stairs." : `Floor ${depth}.`}${mod}`,
    x: camp.x,
    y: camp.y,
  });
}

async function settle(ctx: MutationCtx, floorId: Id<"cungeonFloors">, by: Id<"users">) {
  const floor = (await ctx.db.get(floorId))!;
  if (stateOf(floor) !== "on") return;
  const now = Date.now();
  const players = await rowsOf(ctx, "cungeonPlayers", floorId);
  const standing = players.filter((p) => !p.down && !p.below && active(p, now));
  if (standing.length > 0) {
    if (players.some((p) => p.down)) {
      const idleAt = Math.max(...standing.map((p) => p.at)) + IDLE_MS;
      await ctx.scheduler.runAt(idleAt + 1000, internal.cungeon.settleLater, { n: floor.n });
    }
    return;
  }
  if (players.some((p) => p.below)) await descend(ctx, floor);
  else if (modeOf(floor) !== "versus") await endRun(ctx, floor, "lost", by);
}

export const settleLater = internalMutation({
  args: { n: v.number() },
  handler: async (ctx, { n }) => {
    const floor = await hub(ctx);
    if (!floor || floor.n !== n || stateOf(floor) !== "on") return;
    const someone = (await rowsOf(ctx, "cungeonPlayers", floor._id)).find((p) => p.down);
    if (someone) await settle(ctx, floor._id, someone.userId);
  },
});

export const descendLater = internalMutation({
  args: { n: v.number() },
  handler: async (ctx, { n }) => {
    const floor = await hub(ctx);
    if (!floor || floor.n !== n || stateOf(floor) !== "on") return;
    await descend(ctx, floor);
  },
});

async function knockedOut(ctx: MutationCtx, floor: Hub, p: Doc<"cungeonPlayers">, f: Floor, by: string) {
  const name = await displayName(ctx, p.userId);
  const kit = kitOf(p);
  if (kit.items.includes("feather")) {
    const items = [...kit.items];
    items.splice(items.indexOf("feather"), 1);
    await ctx.db.patch(p._id, { hp: Math.ceil(p.maxHp / 2), items, at: Date.now() });
    await event(ctx, p, { kind: "revive", text: `${name}'s phoenix feather burned and got them back up` });
    return;
  }
  if (modeOf(floor) === "versus") {
    if (p.gold > 0) await ctx.db.insert("cungeonPiles", { floorId: p.floorId, x: p.x, y: p.y, gold: p.gold });
    const spot = campSpot(f, p.moves);
    await event(ctx, p, {
      kind: "down",
      text: `${name} was knocked out by ${by}${p.gold > 0 ? ` and dropped ${p.gold} gold` : ""}`,
      amount: p.gold,
    });
    await ctx.db.patch(p._id, {
      hp: p.maxHp,
      gold: 0,
      x: spot.x,
      y: spot.y,
      path: [spot.x, spot.y],
      moves: p.moves + 1,
      downs: (p.downs ?? 0) + 1,
      fighting: undefined,
      back: undefined,
      at: Date.now(),
    });
    return;
  }
  await event(ctx, p, { kind: "down", text: `${name} was knocked out by ${by}. Walk over to pick them up.` });
  await ctx.db.patch(p._id, { hp: 0, down: true, downs: (p.downs ?? 0) + 1, fighting: undefined, back: undefined, at: Date.now() });
  for (const other of await rowsOf(ctx, "cungeonPlayers", p.floorId))
    if (other.userId !== p.userId && !other.down)
      await notify(ctx, other.userId, {
        title: TITLE,
        body: `${name} is down on floor ${depthOf(floor)}. Go pick them up.`,
        url: PATH,
        tag: "cungeon",
      });
  await settle(ctx, p.floorId, p.userId);
}

function credit(foe: Doc<"cungeonEnemies">, userId: Id<"users">, n: number) {
  const dealt = foe.dealt ?? [];
  if (n <= 0) return dealt;
  const mine = dealt.find((d) => d.userId === userId);
  return mine ? dealt.map((d) => (d === mine ? { userId, n: d.n + n } : d)) : [...dealt, { userId, n }];
}

async function slay(ctx: MutationCtx, floor: Hub, p: Doc<"cungeonPlayers">, foe: Doc<"cungeonEnemies">, f: Floor) {
  const mode = modeOf(floor);
  const versus = mode === "versus";
  const name = await displayName(ctx, p.userId);
  const kind = foe.kind as EnemyKind;
  const base = lootOf(Math.random, kind, !!foe.elite, f.depth, f.mod) + (foe.purse ?? 0);
  await ctx.db.delete(foe._id);
  const rows = await rowsOf(ctx, "cungeonPlayers", p.floorId);
  const dealt = foe.dealt ?? [];
  const hit = dealt.reduce((sum, d) => sum + d.n, 0);
  const cut = (userId: Id<"users">) =>
    !versus || !hit ? base : Math.round((base * (dealt.find((d) => d.userId === userId)?.n ?? 0)) / hit);
  const loot = withGreed(cut(p.userId), kitOf(p));
  const others = rows.filter(
    (o) => o.userId !== p.userId && (o.fighting === foe._id || (versus && dealt.some((d) => d.userId === o.userId))),
  );
  const offer = kind === "mimic" ? offerItems(Math.random, kitOf(p), f.depth, f.mod === "blessed" ? 4 : 3) : undefined;
  await ctx.db.patch(p._id, {
    gold: p.gold + loot,
    earned: (p.earned ?? 0) + loot,
    kills: (p.kills ?? 0) + 1,
    fighting: undefined,
    back: undefined,
    offer: offer?.length ? offer : p.offer,
    at: Date.now(),
  });
  const shared = !versus && others.length > 0;
  const split = versus && others.some((o) => cut(o.userId) > 0);
  const names = shared ? [name, ...(await Promise.all(others.map((o) => displayName(ctx, o.userId))))] : [name];
  const who = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : name;
  await event(ctx, p, {
    kind: "kill",
    text: `${who} slew the ${foeName(foe)} for ${loot} gold${shared ? " each" : split ? " and split the rest by damage" : ""}`,
    x: foe.x,
    y: foe.y,
    amount: loot,
  });
  for (const other of others) {
    const share = withGreed(cut(other.userId), kitOf(other));
    const stop = other.fighting === foe._id ? { fighting: undefined, back: undefined } : {};
    const paid = versus && other.below ? { banked: other.banked + share } : { gold: other.gold + share };
    await ctx.db.patch(other._id, { ...paid, earned: (other.earned ?? 0) + share, ...stop });
    if (versus)
      await notify(ctx, other.userId, {
        title: TITLE,
        body: share ? `${name} finished your ${foeName(foe)}. Your share: ${share} gold` : `${name} stole your ${foeName(foe)} kill`,
        url: PATH,
        tag: "cungeon",
      });
  }
  if (!foe.guard) return;
  if (kind === "wyrm" && isFinal(mode, f.depth)) {
    await endRun(ctx, (await ctx.db.get(floor._id))!, mode === "versus" ? "over" : "won", p.userId);
    return;
  }
  await event(ctx, p, { kind: "open", text: `The stairs are open. Everyone to the stairs!`, x: f.stairs.x, y: f.stairs.y });
}

async function hurt(
  ctx: MutationCtx,
  floor: Hub,
  p: Doc<"cungeonPlayers">,
  f: Floor,
  damage: number,
  by: string,
  patch: Partial<Doc<"cungeonPlayers">> = {},
) {
  const left = p.hp - damage;
  if (left <= 0) {
    if (Object.keys(patch).length) await ctx.db.patch(p._id, patch);
    await knockedOut(ctx, floor, { ...p, ...patch }, f, by);
    return true;
  }
  await ctx.db.patch(p._id, { ...patch, hp: left, at: Date.now() });
  return false;
}

async function takeStairs(ctx: MutationCtx, floor: Hub, p: Doc<"cungeonPlayers">, patch: Partial<Doc<"cungeonPlayers">>) {
  const versus = modeOf(floor) === "versus";
  const gold = patch.gold ?? p.gold;
  const name = await displayName(ctx, p.userId);
  await ctx.db.patch(p._id, {
    ...patch,
    below: true,
    gold: versus ? 0 : gold,
    banked: versus ? p.banked + gold : p.banked,
    best: Math.max(p.best, versus ? gold : p.best),
  });
  await event(
    ctx,
    { ...p, ...patch },
    {
      kind: "stairs",
      text: versus ? `${name} took the stairs and banked ${gold} gold` : `${name} is waiting at the bottom of the stairs`,
      amount: versus ? gold : undefined,
    },
  );
  if (!floor.descendAt) {
    await ctx.db.patch(floor._id, { descendAt: Date.now() + STAIRS_WAIT_MS });
    await ctx.scheduler.runAfter(STAIRS_WAIT_MS, internal.cungeon.descendLater, { n: floor.n });
  }
  await settle(ctx, floor._id, p.userId);
}

async function mug(
  ctx: MutationCtx,
  floor: Hub,
  p: Doc<"cungeonPlayers">,
  rival: Doc<"cungeonPlayers">,
  f: Floor,
  patch: Partial<Doc<"cungeonPlayers">>,
) {
  const now = Date.now();
  const name = await displayName(ctx, p.userId);
  const theirName = await displayName(ctx, rival.userId);
  const where = { ...p, ...patch };
  if (rival.fighting || rival.below || roomAt(rival.x, rival.y) === f.start || roomAt(where.x, where.y) === f.start) {
    await ctx.db.patch(p._id, patch);
    return { mugged: false };
  }
  if (p.mugAt && now - p.mugAt < MUG_COOLDOWN_MS) {
    await ctx.db.patch(p._id, patch);
    return { mugged: false, wait: Math.ceil((MUG_COOLDOWN_MS - (now - p.mugAt)) / 1000) };
  }
  if (rival.robbedAt && now - rival.robbedAt < MUG_COOLDOWN_MS) {
    await ctx.db.patch(p._id, patch);
    return { mugged: false, shaken: Math.ceil((MUG_COOLDOWN_MS - (now - rival.robbedAt)) / 1000) };
  }
  const round = duel(Math.random, kitOf(p), kitOf(rival));
  const myGold = patch.gold ?? p.gold;
  const stolen = round.toThem > 0 ? Math.min(rival.gold, MUG_STEAL * round.toThem) : 0;
  const lost = round.toMe > 0 ? Math.min(myGold, MUG_STEAL * round.toMe) : 0;
  const text =
    round.toThem > 0
      ? `${name} mugged ${theirName}, ${round.myTotal} vs ${round.theirTotal}, for ${round.toThem} damage and ${stolen} gold`
      : round.toMe > 0
        ? `${name} tried to mug ${theirName} and lost, ${round.myTotal} vs ${round.theirTotal}: ${round.toMe} damage and ${lost} gold`
        : `${name} and ${theirName} squared off and tied ${round.myTotal} all`;
  await event(ctx, where, {
    kind: "mug",
    text,
    x: rival.x,
    y: rival.y,
    mine: round.mine,
    theirs: round.theirs,
    totals: [round.myTotal, round.theirTotal],
    amount: round.toThem || -round.toMe,
  });
  const mine = { ...patch, mugAt: now, gold: myGold + stolen - lost, ...(round.toMe > 0 ? { robbedAt: now } : {}) };
  if (round.toMe > 0) await hurt(ctx, floor, { ...p, ...mine }, f, round.toMe, theirName, mine);
  else await ctx.db.patch(p._id, mine);
  if (round.toThem > 0) {
    await notify(ctx, rival.userId, { title: TITLE, body: `${name} mugged you for ${stolen} gold`, url: PATH, tag: "cungeon" });
    await hurt(ctx, floor, rival, f, round.toThem, name, { gold: rival.gold - stolen, robbedAt: now });
  }
  if (round.toMe > 0) {
    const body = lost ? `${name} tried to mug you. You took ${lost} gold off them` : `${name} tried to mug you and lost`;
    await notify(ctx, rival.userId, { title: TITLE, body, url: PATH, tag: "cungeon" });
    if (lost) await ctx.db.patch(rival._id, { gold: rival.gold + lost });
  }
  return { mugged: true };
}

export const move = mutation({
  args: { x: v.number(), y: v.number(), ...onFloor },
  handler: async (ctx, { x, y, n }) => {
    const { floor, p, f, on } = await me(ctx, n);
    if (p.down) return fail("You're down. A teammate has to pick you up.");
    if (p.below) return fail("You're at the bottom of the stairs. The others are coming.");
    if (p.fighting && (await ctx.db.get(p.fighting))) return fail("Fight it or run.");
    if (p.offer?.length) return fail("Pick an item first.");
    const [enemies, chests, piles, players] = await Promise.all([
      on ? rowsOf(ctx, "cungeonEnemies", floor._id) : [],
      on ? rowsOf(ctx, "cungeonChests", floor._id) : [],
      rowsOf(ctx, "cungeonPiles", floor._id),
      rowsOf(ctx, "cungeonPlayers", floor._id),
    ]);
    const versus = modeOf(floor) === "versus";
    const buddy = on
      ? players.find((o) => o.userId !== p.userId && o.x === x && o.y === y && !o.below && (versus ? !o.down : o.down))
      : undefined;
    const blockers = [...chests, f.fire, f.merchant, ...(buddy ? [buddy] : [])];
    const walk = plan(f, p, { x, y }, blockers, enemies);
    if (!walk) return fail("You can't get there.");
    const end = walk.path.at(-1) ?? { x: p.x, y: p.y };
    const before = walk.path.length > 1 ? walk.path[walk.path.length - 2] : { x: p.x, y: p.y };
    const seen = new Set(p.seen);
    for (const s of walk.path) seen.add(roomAt(s.x, s.y));
    let gold = p.gold;
    const name = await displayName(ctx, p.userId);
    const stepped = new Set(walk.path.map((s) => `${s.x},${s.y}`));
    for (const pile of piles)
      if (stepped.has(`${pile.x},${pile.y}`)) {
        gold += pile.gold;
        await ctx.db.delete(pile._id);
        await event(ctx, p, { kind: "loot", text: `${name} scooped up ${pile.gold} gold`, x: pile.x, y: pile.y, amount: pile.gold });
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
    if (foe?.guard && p.fighting !== foe._id && !players.some((o) => o.fighting === foe._id))
      await event(
        ctx,
        { ...p, ...patch },
        { kind: "guard", text: `${name} is taking on the ${foeName(foe)} by the stairs`, x: foe.x, y: foe.y },
      );
    if (foe || !on) {
      await ctx.db.patch(p._id, patch);
      return { engaged: foe?._id ?? null, steps: walk.path.length };
    }
    if (buddy && adjacent(buddy, end)) {
      if (versus) return { engaged: null, steps: walk.path.length, ...(await mug(ctx, floor, p, buddy, f, patch)) };
      await ctx.db.patch(p._id, patch);
      await ctx.db.patch(buddy._id, { down: undefined, hp: Math.ceil(buddy.maxHp / 3), at: Date.now() });
      await event(ctx, buddy, { kind: "revive", text: `${name} picked ${await displayName(ctx, buddy.userId)} back up` });
      await notify(ctx, buddy.userId, { title: TITLE, body: `${name} picked you back up`, url: PATH, tag: "cungeon" });
      return { engaged: null, steps: walk.path.length };
    }
    const chest = chests.find((c) => c.x === x && c.y === y && !c.openedBy && adjacent(c, end));
    if (chest) {
      const mimic = f.chests.find((c) => c.x === chest.x && c.y === chest.y)?.mimic;
      if (mimic) {
        await ctx.db.delete(chest._id);
        const s = foeStats("mimic", f.depth, false, 1, f.mod);
        const id = await ctx.db.insert("cungeonEnemies", {
          floorId: floor._id,
          kind: "mimic",
          x: chest.x,
          y: chest.y,
          hp: s.hp,
          maxHp: s.hp,
          dice: s.dice,
          fury: s.fury,
        });
        await ctx.db.patch(p._id, { ...patch, fighting: id, back: before });
        await event(ctx, p, { kind: "mimic", text: `The chest ${name} opened was a mimic!`, x: chest.x, y: chest.y });
        return { engaged: id, steps: walk.path.length };
      }
      const kit = kitOf(p);
      const faces = rollDice(Math.random, p.dice, p.luck);
      const found = withGreed(chestGold(faces, f.depth, f.mod), kit);
      await ctx.db.patch(chest._id, { openedBy: p.userId });
      patch = {
        ...patch,
        gold: gold + found,
        earned: (p.earned ?? 0) + found,
        offer: offerItems(Math.random, kit, f.depth, f.mod === "blessed" ? 4 : 3),
      };
      await event(ctx, p, {
        kind: "chest",
        text: `${name} rolled ${faces.join(" + ")} on a chest for ${found} gold`,
        x: chest.x,
        y: chest.y,
        mine: faces,
        amount: found,
      });
    }
    const atStairs = end.x === f.stairs.x && end.y === f.stairs.y && x === f.stairs.x && y === f.stairs.y;
    if (atStairs) {
      const guard = enemies.find((e) => e.guard);
      if (guard) {
        return fail(`The stairs are sealed until the ${foeName(guard)} falls.`);
      }
      if (!isFinal(modeOf(floor), f.depth)) {
        await takeStairs(ctx, floor, p, patch);
        return { engaged: null, steps: walk.path.length };
      }
    }
    await ctx.db.patch(p._id, patch);
    return { engaged: null, steps: walk.path.length, shop: x === f.merchant.x && y === f.merchant.y && adjacent(f.merchant, end) };
  },
});

export const fight = mutation({
  args: onFloor,
  handler: async (ctx, { n }) => {
    const { floor, p, f } = await me(ctx, n);
    const foe = p.fighting ? await ctx.db.get(p.fighting) : null;
    if (!foe) {
      if (p.fighting) await ctx.db.patch(p._id, { fighting: undefined, back: undefined });
      return { gone: true as const };
    }
    if (!adjacent(foe, p)) return fail("It's out of reach.");
    const players = await rowsOf(ctx, "cungeonPlayers", p.floorId);
    const allies = players.filter((o) => o.userId !== p.userId && o.fighting === foe._id && adjacent(o, foe)).length;
    const stats = foeOf(foe);
    const round = clash(Math.random, kitOf(p), stats, allies);
    const name = await displayName(ctx, p.userId);
    const what = foeName(foe);
    const hp = foe.hp - round.toThem;
    const verdict =
      round.toThem > 0
        ? `hit the ${what} for ${round.toThem}`
        : round.toMe > 0
          ? `took ${round.toMe} from the ${what}`
          : `clashed with the ${what}`;
    const perks = round.perks.map((i) => ITEMS[i].name.toLowerCase());
    await event(ctx, p, {
      kind: "roll",
      text: `${name} rolled ${round.myTotal} vs ${round.theirTotal} and ${verdict}${perks.length ? ` (${perks.join(", ")})` : ""}`,
      x: foe.x,
      y: foe.y,
      mine: round.mine,
      theirs: round.theirs,
      totals: [round.myTotal, round.theirTotal],
      amount: round.toThem || -round.toMe,
    });
    const dealt = credit(foe, p.userId, Math.min(foe.hp, round.toThem));
    if (hp <= 0) {
      if (round.heal) await ctx.db.patch(p._id, { hp: Math.min(p.maxHp, p.hp + round.heal) });
      await slay(ctx, floor, (await ctx.db.get(p._id))!, { ...foe, dealt }, f);
      const after = (await ctx.db.get(floor._id))!;
      const down =
        round.toMe > 0 && stateOf(after) === "on" ? await hurt(ctx, after, (await ctx.db.get(p._id))!, f, round.toMe, `a ${what}`) : false;
      return { gone: false as const, round, killed: true, down };
    }
    const kind = foe.kind as EnemyKind;
    const stolen = kind === "goblin" && round.toMe > 0 ? Math.min(p.gold, GOBLIN_STEAL * round.toMe) : 0;
    await ctx.db.patch(foe._id, {
      hp: kind === "wraith" ? Math.min(stats.maxHp, hp + round.toMe) : hp,
      purse: stolen ? (foe.purse ?? 0) + stolen : foe.purse,
      dealt,
    });
    if (stolen)
      await event(ctx, p, {
        kind: "steal",
        text: `The goblin snatched ${stolen} gold from ${name}. Kill it to get it back.`,
        x: foe.x,
        y: foe.y,
      });
    const healed = Math.min(p.maxHp, p.hp + round.heal);
    const down = await hurt(ctx, floor, { ...p, hp: healed }, f, round.toMe, `a ${what}`, { gold: p.gold - stolen, hp: healed });
    return { gone: false as const, round, killed: false, down };
  },
});

export const run = mutation({
  args: onFloor,
  handler: async (ctx, { n }) => {
    const { floor, p, f } = await me(ctx, n);
    if (!p.fighting) return { escaped: true, roll: 0 };
    const foe = await ctx.db.get(p.fighting);
    const kit = kitOf(p);
    const [roll] = rollDice(Math.random, [6], p.luck);
    const ghost = foe?.kind === "ghost";
    const escaped = kit.items.includes("boots") || (!ghost && roll >= ESCAPE_ON);
    const back = p.back ?? { x: p.x, y: p.y };
    const name = await displayName(ctx, p.userId);
    const what = foe ? foeName(foe) : "nothing";
    await event(ctx, p, {
      kind: "flee",
      text: escaped
        ? `${name} rolled a ${roll} and got away from the ${what}`
        : ghost
          ? `${name} tried to outrun the ghost. It's right there, and it hit for 1`
          : `${name} rolled a ${roll} and got clipped running from the ${what}`,
      mine: [roll],
    });
    if (escaped) {
      await ctx.db.patch(p._id, {
        x: back.x,
        y: back.y,
        path: [p.x, p.y, back.x, back.y],
        moves: p.moves + 1,
        fighting: undefined,
        back: undefined,
        at: Date.now(),
      });
      return { escaped, roll };
    }
    const away = ghost
      ? {}
      : { x: back.x, y: back.y, path: [p.x, p.y, back.x, back.y], moves: p.moves + 1, fighting: undefined, back: undefined };
    await hurt(ctx, floor, p, f, 1, `a ${what}`, away);
    return { escaped, roll };
  },
});

async function lit(ctx: MutationCtx, p: Doc<"cungeonPlayers">, item: string) {
  if (item !== "lantern") return {};
  const floor = await ctx.db.get(p.floorId);
  if (!floor || stateOf(floor) !== "on") return {};
  const f = floorOf(floor);
  const room = roomAt(f.stairs.x, f.stairs.y);
  return p.seen.includes(room) ? {} : { seen: [...p.seen, room] };
}

export const pick = mutation({
  args: { item: v.optional(v.string()), boon: v.optional(v.string()), ...onFloor },
  handler: async (ctx, args) => {
    const { p } = await me(ctx, args.n);
    const item = args.item ?? args.boon ?? "";
    if (!p.offer?.includes(item) || !isItem(item)) return;
    const kit = kitOf(p);
    const next = canTake(kit, item) ? applyItem(kit, item) : kit;
    await ctx.db.patch(p._id, { ...next, offer: undefined, at: Date.now(), ...(await lit(ctx, p, item)) });
    await event(ctx, p, { kind: "boon", text: `${await displayName(ctx, p.userId)} took the ${ITEMS[item].name.toLowerCase()}` });
  },
});

export const skip = mutation({
  args: onFloor,
  handler: async (ctx, { n }) => {
    const { p } = await me(ctx, n);
    if (p.offer?.length) await ctx.db.patch(p._id, { offer: undefined, at: Date.now() });
  },
});

export const buy = mutation({
  args: { item: v.string(), ...onFloor },
  handler: async (ctx, { item, n }) => {
    const { floor, p, f, on } = await me(ctx, n);
    if (!on || !isItem(item)) return fail("The merchant's packed up.");
    if (!adjacent(p, f.merchant)) return fail("Walk up to the merchant first.");
    const ware = stockOf(floor.seed, f.depth).find((w) => w.item === item);
    if (!ware) return fail("The merchant doesn't have that.");
    const kit = kitOf(p);
    const why = cantBuy(kit, ware, p.gold, p.bought ?? []);
    if (why) return fail(why);
    await ctx.db.patch(p._id, {
      ...applyItem(kit, item),
      gold: p.gold - ware.price,
      bought: item === "potion" ? p.bought : [...(p.bought ?? []), item],
      at: Date.now(),
      ...(await lit(ctx, p, item)),
    });
    await event(ctx, p, {
      kind: "buy",
      text: `${await displayName(ctx, p.userId)} bought the ${ITEMS[item].name.toLowerCase()} for ${ware.price} gold`,
    });
  },
});

export const use = mutation({
  args: { item: v.string(), ...onFloor },
  handler: async (ctx, { item, n }) => {
    const { floor, p, f } = await me(ctx, n);
    const kit = kitOf(p);
    if (!isItem(item) || !kit.bag.includes(item)) return fail("You don't have that.");
    if (p.down) return fail("You're down.");
    const bag = [...kit.bag];
    bag.splice(bag.indexOf(item), 1);
    const name = await displayName(ctx, p.userId);
    const foe = p.fighting ? await ctx.db.get(p.fighting) : null;
    if (item === "potion") {
      if (p.hp >= p.maxHp) return fail("You're already at full health.");
      const hp = Math.min(p.maxHp, p.hp + POTION_HEAL);
      await ctx.db.patch(p._id, { bag, hp, at: Date.now() });
      await event(ctx, p, { kind: "heal", text: `${name} drank a red potion`, amount: hp - p.hp });
      return;
    }
    if (item === "map") {
      await ctx.db.patch(p._id, { bag, seen: f.rooms.map((r) => r.id), at: Date.now() });
      await event(ctx, p, { kind: "use", text: `${name} read a cave map` });
      return;
    }
    if (!foe) return fail("Use that in a fight.");
    if (item === "smoke") {
      const back = p.back ?? { x: p.x, y: p.y };
      await ctx.db.patch(p._id, {
        bag,
        x: back.x,
        y: back.y,
        path: [p.x, p.y, back.x, back.y],
        moves: p.moves + 1,
        fighting: undefined,
        back: undefined,
        at: Date.now(),
      });
      await event(ctx, p, { kind: "use", text: `${name} vanished in a puff of smoke` });
      return;
    }
    const damage = BOMB_DAMAGE - (foe.kind === "golem" ? 1 : 0);
    await ctx.db.patch(p._id, { bag, at: Date.now() });
    await event(ctx, p, {
      kind: "bomb",
      text: `${name} threw a bomb at the ${foeName(foe)} for ${damage}`,
      x: foe.x,
      y: foe.y,
      amount: damage,
    });
    const dealt = credit(foe, p.userId, Math.min(foe.hp, damage));
    if (foe.hp - damage <= 0) await slay(ctx, floor, (await ctx.db.get(p._id))!, { ...foe, dealt }, f);
    else await ctx.db.patch(foe._id, { hp: foe.hp - damage, dealt });
  },
});

export const quit = mutation({
  args: { n: v.number() },
  handler: async (ctx, { n }) => {
    const { floor, userId } = await me(ctx);
    if (floor.n !== n || stateOf(floor) !== "on") return;
    await endRun(ctx, floor, modeOf(floor) === "versus" ? "over" : "lost", userId, true);
  },
});

export const newFloor = mutation({
  args: { n: v.number() },
  handler: async (ctx, { n }) => {
    const { floor } = await me(ctx);
    if (floor.n !== n || stateOf(floor) === "on") return;
    await wipe(ctx, floor._id);
    const seed = randomSeed(Math.random);
    await ctx.db.patch(floor._id, { seed, n: n + 1, at: Date.now(), state: "camp", depth: undefined, descendAt: undefined });
    const f = floorOf({ seed, state: "camp" });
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
        below: undefined,
        down: undefined,
      });
    }
  },
});
