import { describe, expect, test } from "vitest";
import {
  BOON_KEYS,
  CELL,
  ENEMIES,
  H,
  W,
  adjacent,
  aimFor,
  applyBoon,
  buildFloor,
  campSpots,
  canTake,
  chestGold,
  clash,
  freshKit,
  idx,
  isFloor,
  offerBoons,
  overkill,
  plan,
  rngOf,
  rollDice,
  roomAt,
  total,
  withGreed,
} from "./engine";

const SEEDS = [1, 7, 42, 99, 1234, 98765, 2_000_000];

describe("the floor", () => {
  test("a seed always builds the same cave", () => {
    const a = buildFloor(42);
    const b = buildFloor(42);
    expect(Array.from(a.tiles)).toEqual(Array.from(b.tiles));
    expect(a.enemies).toEqual(b.enemies);
    expect(a.chests).toEqual(b.chests);
    expect(Array.from(buildFloor(43).tiles)).not.toEqual(Array.from(a.tiles));
  });

  test.each(SEEDS)("seed %i: every room links up, the stairs are deepest, and there's a troll by them", (seed) => {
    const f = buildFloor(seed);
    expect(f.rooms).toHaveLength(16);
    expect(f.rooms[f.start].kind).toBe("camp");
    const stairs = f.rooms[roomAt(f.stairs.x, f.stairs.y)];
    expect(stairs.kind).toBe("stairs");
    expect(stairs.depth).toBe(Math.max(...f.rooms.map((r) => r.depth)));
    expect(f.rooms.filter((r) => r.kind === "treasure")).toHaveLength(4);
    expect(f.enemies.filter((e) => e.kind === "troll")).toHaveLength(1);
    expect(f.chests.length).toBeGreaterThanOrEqual(3);
    for (const r of f.rooms) expect(isFloor(f, r.x, r.y), `room ${r.id} has a middle`).toBe(true);
  });

  test.each(SEEDS)("seed %i: from camp you can reach every room's middle, the stairs, every chest and every monster", (seed) => {
    const f = buildFloor(seed);
    const from = campSpots(f)[0];
    for (const r of f.rooms) expect(plan(f, from, r, [...f.chests, f.fire], []), `room ${r.id}`).not.toBeNull();
    for (const c of f.chests) expect(plan(f, from, c, [...f.chests, f.fire], [])).not.toBeNull();
    for (const e of f.enemies) expect(plan(f, from, e, [...f.chests, f.fire], f.enemies)).not.toBeNull();
  });

  test.each(SEEDS)("seed %i: monsters and chests sit off the corridors, so walking room to room never bumps into one", (seed) => {
    const f = buildFloor(seed);
    for (const thing of [...f.enemies, ...f.chests, f.fire]) {
      const room = f.rooms[roomAt(thing.x, thing.y)];
      expect(Math.abs(thing.x - room.x)).toBeGreaterThanOrEqual(2);
      expect(Math.abs(thing.y - room.y)).toBeGreaterThanOrEqual(2);
    }
    const from = campSpots(f)[0];
    const walk = plan(
      f,
      from,
      f.stairs,
      [...f.chests, f.fire],
      f.enemies.filter((e) => e.kind !== "troll"),
    );
    expect(walk?.engaged).toBeNull();
    expect(walk?.path.at(-1)).toEqual(f.stairs);
  });

  test("the outer edge of the map is always rock, and rooms stay inside their cells", () => {
    for (const seed of SEEDS) {
      const f = buildFloor(seed);
      for (let x = 0; x < W; x++) expect(f.tiles[idx(x, 0)] + f.tiles[idx(x, H - 1)]).toBe(0);
      for (let y = 0; y < H; y++) expect(f.tiles[idx(0, y)] + f.tiles[idx(W - 1, y)]).toBe(0);
      expect(CELL * 4).toBe(W);
    }
  });

  test("camp has room for a crowd, never on the fire", () => {
    const f = buildFloor(7);
    const spots = campSpots(f);
    expect(spots.length).toBeGreaterThanOrEqual(8);
    for (const s of spots) {
      expect(isFloor(f, s.x, s.y)).toBe(true);
      expect(s).not.toEqual(f.fire);
    }
  });
});

describe("walking", () => {
  const f = buildFloor(7);
  const from = campSpots(f)[0];

  test("each step is to a neighbouring floor tile", () => {
    const walk = plan(f, from, f.stairs, [...f.chests, f.fire], [])!;
    let at = from;
    for (const s of walk.path) {
      expect(adjacent(at, s)).toBe(true);
      expect(isFloor(f, s.x, s.y)).toBe(true);
      at = s;
    }
  });

  test("tapping a monster walks up beside it and starts the fight", () => {
    const foe = f.enemies[0];
    const walk = plan(f, from, foe, [...f.chests, f.fire], f.enemies)!;
    expect(adjacent(walk.path.at(-1)!, foe)).toBe(true);
    expect(f.enemies[walk.engaged!]).toEqual(foe);
  });

  test("walking past a monster's side stops you there", () => {
    const foe = { x: 10, y: 10 };
    const tiles = new Uint8Array(W * H);
    for (let x = 5; x <= 15; x++) tiles[idx(x, 11)] = 1;
    const corridor = { ...f, tiles };
    const walk = plan(corridor, { x: 5, y: 11 }, { x: 15, y: 11 }, [], [foe])!;
    expect(walk.path.at(-1)).toEqual({ x: 10, y: 11 });
    expect(walk.engaged).toBe(0);
  });

  test("rock and blocked tiles can't be reached", () => {
    expect(plan(f, from, { x: 0, y: 0 }, [], [])).toBeNull();
    expect(plan(f, from, { x: -1, y: 3 }, [], [])).toBeNull();
  });

  test("a tap on rock beside the floor walks to the nearest floor tile, and a tap deep in rock goes nowhere", () => {
    const tiles = new Uint8Array(W * H);
    for (let x = 5; x <= 15; x++) tiles[idx(x, 11)] = 1;
    const corridor = { ...f, tiles };
    const start = { x: 5, y: 11 };
    expect(aimFor(corridor, start, { x: 9, y: 11 }, [], [])).toEqual({ x: 9, y: 11 });
    expect(aimFor(corridor, start, { x: 12, y: 10 }, [], [])).toEqual({ x: 12, y: 11 });
    expect(aimFor(corridor, start, { x: 12, y: 13 }, [], [])).toEqual({ x: 12, y: 11 });
    expect(aimFor(corridor, start, { x: 12, y: 20 }, [], [])).toBeNull();
    expect(aimFor(corridor, start, { x: -3, y: 11 }, [], [])).toBeNull();
  });

  test("every rock tile next to the cave floor aims at a floor tile you can walk to", () => {
    for (const seed of SEEDS) {
      const cave = buildFloor(seed);
      const at = campSpots(cave)[0];
      const blockers = [...cave.chests, cave.fire];
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          if (isFloor(cave, x, y) || ![-1, 0, 1].some((dy) => [-1, 0, 1].some((dx) => isFloor(cave, x + dx, y + dy)))) continue;
          const aim = aimFor(cave, at, { x, y }, blockers, cave.enemies);
          expect(aim, `seed ${seed} rock ${x},${y}`).not.toBeNull();
          expect(plan(cave, at, aim!, blockers, cave.enemies)).not.toBeNull();
        }
    }
  });

  test("tapping a chest walks up beside it", () => {
    const chest = f.chests[0];
    const walk = plan(f, from, chest, [...f.chests, f.fire], [])!;
    expect(adjacent(walk.path.at(-1)!, chest)).toBe(true);
  });
});

describe("dice", () => {
  test("overkill grows slowly: 1, then 2 more, then 3 more for each extra point of damage", () => {
    expect([0, 1, 2, 3, 4, 5, 6, 9, 10, 14, 15, 21].map(overkill)).toEqual([0, 1, 1, 2, 2, 2, 3, 3, 4, 4, 5, 6]);
  });

  test("a roll is one face per die, inside each die's sides", () => {
    const rng = rngOf(3);
    for (let i = 0; i < 200; i++) {
      const faces = rollDice(rng, [4, 6, 20]);
      expect(faces).toHaveLength(3);
      faces.forEach((face, j) => {
        expect(face).toBeGreaterThanOrEqual(1);
        expect(face).toBeLessThanOrEqual([4, 6, 20][j]);
      });
    }
  });

  test("a rabbit's foot rerolls 1s", () => {
    const always1 = () => 0;
    expect(rollDice(always1, [6, 6])).toEqual([1, 1]);
    let n = 0;
    const firstOne = () => (n++ === 0 ? 0 : 0.99);
    expect(rollDice(firstOne, [6, 6], 1)).toEqual([6, 6]);
  });

  test("the higher roll deals the overkill; a tie hurts nobody", () => {
    const kit = freshKit();
    for (let s = 1; s < 60; s++) {
      const c = clash(rngOf(s), kit, ENEMIES.skeleton.dice);
      expect(c.myTotal).toBe(total(c.mine));
      if (c.myTotal > c.theirTotal) expect([c.toThem, c.toMe]).toEqual([overkill(c.myTotal - c.theirTotal), 0]);
      else if (c.myTotal < c.theirTotal) expect([c.toThem, c.toMe]).toEqual([0, overkill(c.theirTotal - c.myTotal)]);
      else expect([c.toThem, c.toMe]).toEqual([0, 0]);
    }
  });

  test("a sharpened edge adds to every roll", () => {
    const c = clash(rngOf(5), { ...freshKit(), edge: 2 }, [6]);
    expect(c.myTotal).toBe(total(c.mine) + 2);
  });
});

describe("loot and boons", () => {
  test("chests pay double your roll, and greed adds a quarter each", () => {
    expect(chestGold([3, 4], 0)).toBe(14);
    expect(chestGold([3, 4], 1)).toBe(18);
    expect(withGreed(10, 2)).toBe(15);
  });

  test("boons change the kit", () => {
    const k = freshKit();
    expect(applyBoon(k, "die").dice).toEqual([6, 6, 6]);
    expect(applyBoon(k, "hone").dice).toEqual([8, 6]);
    expect(applyBoon(applyBoon(k, "hone"), "hone").dice).toEqual([8, 8]);
    expect(applyBoon({ ...k, hp: 4 }, "heart")).toMatchObject({ maxHp: 13, hp: 7 });
    expect(applyBoon({ ...k, hp: 2 }, "salve").hp).toBe(10);
    expect(k.dice, "the kit given in isn't changed").toEqual([6, 6]);
  });

  test("an offer is three different boons you can use", () => {
    for (let s = 1; s < 40; s++) {
      const offer = offerBoons(rngOf(s), freshKit());
      expect(new Set(offer).size).toBe(3);
      expect(offer.every((b) => BOON_KEYS.includes(b) && b !== "salve")).toBe(true);
    }
    const full = { ...freshKit(), dice: [20, 20, 20, 20, 20, 20] };
    expect(canTake(full, "die")).toBe(false);
    expect(canTake(full, "hone")).toBe(false);
  });
});
