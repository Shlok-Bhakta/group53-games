import { describe, expect, test } from "vitest";
import {
  BAG_SIZE,
  CELL,
  ENEMIES,
  H,
  ITEM_KEYS,
  ITEMS,
  W,
  adjacent,
  aimFor,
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
  guardianFor,
  hasWyrm,
  idx,
  isFinal,
  isFloor,
  offerItems,
  overkill,
  plan,
  poolFor,
  rngOf,
  rollDice,
  roomAt,
  stockOf,
  total,
  withGreed,
  type Foe,
  type Kit,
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

  test.each(SEEDS)("seed %i: every room links up, the stairs are deepest, and a troll guards them on floor 1", (seed) => {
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
    for (const thing of [...f.enemies, ...f.chests, f.fire, f.merchant]) {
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
    expect(aimFor(corridor, start, { x: 12, y: 10 }, [{ x: 12, y: 11 }], [])).not.toEqual({ x: 12, y: 11 });
  });

  test.each(SEEDS)("seed %i: every rock tile next to the cave floor aims at a floor tile you can walk to", (seed) => {
    const cave = buildFloor(seed);
    const at = campSpots(cave)[0];
    const blockers = [...cave.chests, cave.fire, cave.merchant];
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        if (isFloor(cave, x, y) || ![-1, 0, 1].some((dy) => [-1, 0, 1].some((dx) => isFloor(cave, x + dx, y + dy)))) continue;
        const aim = aimFor(cave, at, { x, y }, blockers, cave.enemies);
        expect(aim, `rock ${x},${y}`).not.toBeNull();
        expect(plan(cave, at, aim!, blockers, cave.enemies)).not.toBeNull();
      }
  });

  test("tapping a chest walks up beside it", () => {
    const chest = f.chests[0];
    const walk = plan(f, from, chest, [...f.chests, f.fire], [])!;
    expect(adjacent(walk.path.at(-1)!, chest)).toBe(true);
  });
});

describe("going deeper", () => {
  test("the merchant sets up in camp, off the fire and the corridors", () => {
    for (const seed of SEEDS) {
      const f = buildFloor(seed);
      expect(roomAt(f.merchant.x, f.merchant.y)).toBe(f.start);
      expect(f.merchant).not.toEqual(f.fire);
      expect(isFloor(f, f.merchant.x, f.merchant.y)).toBe(true);
      expect(campSpots(f)).not.toContainEqual(f.merchant);
    }
  });

  test("each floor deeper brings in nastier monsters, and floor 1 has no elites, mimics or modifiers", () => {
    for (const seed of SEEDS) {
      const one = buildFloor(seed, 1);
      expect(one.enemies.every((e) => !e.elite)).toBe(true);
      expect(one.chests.every((c) => !c.mimic)).toBe(true);
      expect(one.mod).toBeNull();
      for (const depth of [1, 2, 3, 4, 5, 9]) {
        const f = buildFloor(seed, depth);
        for (const e of f.enemies) if (e.kind !== f.guardian) expect(poolFor(depth)).toContain(e.kind);
      }
    }
    expect(poolFor(1)).not.toContain("wraith");
    expect(poolFor(5)).toContain("golem");
  });

  test("the guardian is a troll, then a golem, and the wyrm waits on the last floor", () => {
    expect([1, 2, 3, 4, 5, 6].map((d) => guardianFor(d, false))).toEqual(["troll", "troll", "golem", "golem", "troll", "troll"]);
    expect(guardianFor(3, true)).toBe("wyrm");
    const last = buildFloor(42, 5, true);
    expect(last.enemies.filter((e) => e.kind === "wyrm")).toHaveLength(1);
    expect(roomAt(last.enemies.find((e) => e.kind === "wyrm")!.x, last.enemies.find((e) => e.kind === "wyrm")!.y)).toBe(
      roomAt(last.stairs.x, last.stairs.y),
    );
  });

  test("monsters roll bigger dice, hit harder and have more health the deeper you go", () => {
    const one = foeStats("skeleton", 1, false);
    const five = foeStats("skeleton", 5, false);
    expect(one).toEqual({ dice: [8], hp: 5, fury: 0 });
    expect(five.dice[0]).toBeGreaterThan(8);
    expect(five.hp).toBeGreaterThan(one.hp);
    expect(five.fury).toBeGreaterThan(0);
    expect(foeStats("skeleton", 9, false).dice.length).toBeGreaterThan(1);
  });

  test("an elite rolls one more of its biggest die and has half again the health", () => {
    expect(foeStats("spider", 2, true).dice).toHaveLength(3);
    expect(foeStats("spider", 2, true).hp).toBe(Math.round(foeStats("spider", 2, false).hp * 1.5));
  });

  test("guardians and the wyrm get tougher with more players", () => {
    expect(foeStats("troll", 1, false, 4).hp).toBeGreaterThan(foeStats("troll", 1, false, 1).hp);
    expect(foeStats("wyrm", 5, false, 4).hp).toBeGreaterThan(foeStats("wyrm", 5, false, 1).hp);
  });

  test("co-op ends on floor 5, versus on floor 4, endless never, with a wyrm every fifth floor", () => {
    expect(isFinal("coop", 5)).toBe(true);
    expect(isFinal("coop", 4)).toBe(false);
    expect(isFinal("versus", 4)).toBe(true);
    expect(isFinal("endless", 50)).toBe(false);
    expect([4, 5, 10].map((d) => hasWyrm("endless", d))).toEqual([false, true, true]);
  });

  test("a frenzy floor makes monsters roll one more, and a gold rush pays half again", () => {
    expect(foeStats("bat", 3, false, 1, "frenzy").fury).toBe(foeStats("bat", 3, false).fury + 1);
    expect(chestGold([5, 5], 1, "rush")).toBe(Math.round(chestGold([5, 5], 1, null) * 1.5));
  });
});

describe("dice", () => {
  const foe = (dice: number[], extra: Partial<Foe> = {}): Foe => ({ kind: "skeleton", dice, hp: 10, maxHp: 10, fury: 0, ...extra });
  const rigged = (...faces: number[]) => {
    let i = 0;
    return () => faces[i++ % faces.length];
  };

  test("damage is a third of the winning margin, rounded up", () => {
    expect([0, 1, 2, 3, 4, 6, 7, 10, 20].map(overkill)).toEqual([0, 1, 1, 1, 2, 2, 3, 4, 7]);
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

  test("the higher roll deals the damage; a tie hurts nobody", () => {
    const kit = freshKit();
    for (let s = 1; s < 60; s++) {
      const c = clash(rngOf(s), kit, foe([8]));
      expect(c.myTotal).toBe(total(c.mine));
      if (c.myTotal > c.theirTotal) expect([c.toThem, c.toMe]).toEqual([overkill(c.myTotal - c.theirTotal), 0]);
      else if (c.myTotal < c.theirTotal) expect([c.toThem, c.toMe]).toEqual([0, overkill(c.theirTotal - c.myTotal)]);
      else expect([c.toThem, c.toMe]).toEqual([0, 0]);
    }
  });

  test("an edge, the glass dagger and every ally add to your roll; fury and the crown add to theirs", () => {
    const k: Kit = { ...freshKit(), edge: 2, items: ["glass", "crown"] };
    const c = clash(rngOf(5), k, foe([6], { fury: 3 }), 2);
    expect(c.myTotal).toBe(total(c.mine) + 2 + 3 + 2);
    expect(c.theirTotal).toBe(total(c.theirs) + 3 + 2);
  });

  test("the berserker band adds one for every 3 health missing", () => {
    const c = clash(rngOf(5), { ...freshKit(), hp: 3, items: ["rage"] }, foe([6]));
    expect(c.myTotal).toBe(total(c.mine) + 2);
  });

  test("a pair with the twin charm and a half-dead target with the axe hit for 2 more each", () => {
    const sixes = rigged(0.99, 0.99, 0);
    const c = clash(sixes, { ...freshKit(), items: ["twins", "axe"] }, foe([4], { hp: 4 }));
    expect(c.mine).toEqual([6, 6]);
    expect(c.toThem).toBe(overkill(11) + 4);
    expect(c.perks).toEqual(["twins", "axe"]);
  });

  test("a lucky coin wins ties for 1", () => {
    const c = clash(rigged(0.5, 0.5, 0.99), { ...freshKit(), items: ["coin"] }, foe([8]));
    expect(c.myTotal).toBe(c.theirTotal);
    expect(c.toThem).toBe(1);
  });

  test("iron plate softens big hits, spiked mail hits back, and a fang heals when you land one", () => {
    const lose = clash(rigged(0, 0, 0.99, 0.99), { ...freshKit(), items: ["plate", "spikes", "spikes"] }, foe([12, 12]));
    expect(lose.toMe).toBe(overkill(lose.theirTotal - lose.myTotal) - 1);
    expect(lose.toThem).toBe(2);
    const win = clash(rigged(0.99, 0.99, 0), { ...freshKit(), items: ["fang"] }, foe([4]));
    expect(win.heal).toBe(1);
  });

  test("a golem shrugs off a point of every hit", () => {
    const c = clash(rigged(0.99, 0.99, 0, 0), freshKit(), foe([10, 10], { kind: "golem" }));
    expect(c.toThem).toBe(overkill(c.myTotal - c.theirTotal) - 1);
  });

  test("a mugging is your dice against theirs, both with their bonuses", () => {
    const d = duel(rigged(0.99, 0.99, 0, 0), { ...freshKit(), edge: 1 }, freshKit());
    expect([d.myTotal, d.theirTotal]).toEqual([13, 2]);
    expect(d.toThem).toBe(overkill(11));
  });
});

describe("loot and items", () => {
  test("chests pay double your roll, more deeper down, and greed adds a quarter each", () => {
    expect(chestGold([3, 4], 1, null)).toBe(14);
    expect(chestGold([3, 4], 3, null)).toBe(21);
    expect(withGreed(10, { greed: 2, items: [] })).toBe(15);
    expect(withGreed(10, { greed: 0, items: ["crown"] })).toBe(20);
  });

  test("items change the kit, and the kit given in isn't changed", () => {
    const k = freshKit();
    expect(applyItem(k, "die").dice).toEqual([6, 6, 6]);
    expect(applyItem(k, "giant").dice).toEqual([12, 6, 6]);
    expect(applyItem(k, "hone").dice).toEqual([8, 6]);
    expect(applyItem(applyItem(k, "hone"), "hone").dice).toEqual([8, 8]);
    expect(applyItem({ ...k, hp: 4 }, "heart")).toMatchObject({ maxHp: 13, hp: 7 });
    expect(applyItem({ ...k, hp: 2 }, "salve").hp).toBe(10);
    expect(applyItem(k, "glass")).toMatchObject({ maxHp: 6, hp: 6, items: ["glass"] });
    expect(applyItem(k, "edge")).toMatchObject({ edge: 1, items: [] });
    expect(applyItem(k, "fang").items).toEqual(["fang"]);
    expect(applyItem(k, "potion")).toMatchObject({ bag: ["potion"], items: [] });
    expect(k).toEqual(freshKit());
  });

  test("you can carry three bag items, one of each unique item, and six dice", () => {
    const full: Kit = { ...freshKit(), bag: Array.from({ length: BAG_SIZE }, () => "bomb" as const) };
    expect(canTake(full, "potion")).toBe(false);
    expect(canTake(freshKit(), "potion")).toBe(true);
    expect(canTake({ ...freshKit(), items: ["boots"] }, "boots")).toBe(false);
    expect(canTake({ ...freshKit(), items: ["fang"] }, "fang")).toBe(true);
    const maxed = { ...freshKit(), dice: [20, 20, 20, 20, 20, 20] };
    expect(canTake(maxed, "die")).toBe(false);
    expect(canTake(maxed, "giant")).toBe(false);
    expect(canTake(maxed, "hone")).toBe(false);
    expect(canTake(freshKit(), "salve")).toBe(false);
  });

  test("an offer is different items you can take, with legendaries rare on floor 1 and common deep down", () => {
    let shallow = 0;
    let deep = 0;
    for (let s = 1; s < 400; s++) {
      const offer = offerItems(rngOf(s), freshKit(), 1);
      expect(new Set(offer).size).toBe(3);
      expect(offer.every((i) => ITEM_KEYS.includes(i) && canTake(freshKit(), i))).toBe(true);
      shallow += offer.filter((i) => ITEMS[i].tier === 3).length;
      deep += offerItems(rngOf(s), freshKit(), 5).filter((i) => ITEMS[i].tier === 3).length;
    }
    expect(deep).toBeGreaterThan(shallow * 3);
    expect(offerItems(rngOf(1), freshKit(), 1, 4)).toHaveLength(4);
  });

  test("the merchant always has a potion and three other wares, priced higher deeper down", () => {
    for (const seed of SEEDS) {
      const wares = stockOf(seed, 1);
      expect(wares).toEqual(stockOf(seed, 1));
      expect(wares[0].item).toBe("potion");
      expect(new Set(wares.map((w) => w.item)).size).toBe(4);
      expect(stockOf(seed, 4)[0].price).toBeGreaterThan(wares[0].price);
    }
  });

  test("the merchant says why you can't buy something", () => {
    const kit = freshKit();
    const potion = { item: "potion", price: 10 } as const;
    expect(cantBuy(kit, potion, 10, [])).toBeNull();
    expect(cantBuy(kit, potion, 10, ["potion"])).toBeNull();
    expect(cantBuy(kit, potion, 9, [])).toBe("That's 10 gold. You have 9.");
    expect(cantBuy({ ...kit, bag: ["bomb", "bomb", "bomb"] }, potion, 50, [])).toBe("Your bag is full.");
    expect(cantBuy({ ...kit, items: ["boots"] }, { item: "boots", price: 32 }, 50, [])).toBe("You can't use another one.");
    expect(cantBuy(kit, { item: "edge", price: 32 }, 50, ["edge"])).toMatch(/^You already bought that here/);
  });

  test("every monster and item has a name and says what it does", () => {
    for (const e of Object.values(ENEMIES)) expect(e.name.length).toBeGreaterThan(0);
    for (const i of ITEM_KEYS) expect(ITEMS[i].does.length).toBeGreaterThan(0);
  });
});
