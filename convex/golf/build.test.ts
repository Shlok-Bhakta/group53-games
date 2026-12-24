import { describe, expect, test } from "vitest";
import type { Settings } from "../modes";
import { BIOMES } from "./biomes";
import { buildHole, genKey, roomOf, slotOf } from "./build";
import { alongLine, toGo } from "./distance";
import { POWERS, type Course, type Power } from "./engine";
import { worldOf } from "./holes";
import { FINALE, layoutOf, nameOf } from "./wilds/room";

const settings = (over: Settings = {}): Settings => ({ course: 0, holes: 3, seed: 41, biome: 0, mega: 1, boxes: 2, ...over });
const stockedWith = (c: Course) => Object.entries(c.wild!.stock!).map(([i, p]) => [c.boxes[Number(i)], p]);

describe("which hole goes where", () => {
  test("ten mixed holes visit every biome once, and four in a row are laid out four ways", () => {
    for (const seed of [1, 2, 99]) {
      const ten = BIOMES.map((_, slot) => layoutOf({ seed, biome: 0, slot }));
      expect(new Set(ten.map((x) => x.biome)).size).toBe(BIOMES.length);
      expect(new Set(ten.slice(0, 4).map((x) => x.plan)).size).toBe(4);
    }
  });
  test("one biome stays one biome", () => {
    for (const slot of [0, 1, 2, FINALE]) expect(layoutOf({ seed: 5, biome: 5, slot }).biome).toBe("volcano");
  });
  test("no two holes of a course share a name", () => {
    for (const seed of [1, 2, 99]) {
      const names = [...Array(17).keys(), FINALE].map((slot) => nameOf({ seed, biome: 4, slot }));
      expect(new Set(names).size).toBe(18);
    }
  });
  test("only the last hole is a mega map, and only with the finale on", () => {
    expect([0, 1, 2].map((n) => slotOf(settings(), n))).toEqual([0, 1, FINALE]);
    expect([0, 1, 2].map((n) => slotOf(settings({ mega: 0 }), n))).toEqual([0, 1, 2]);
    expect(layoutOf({ seed: 5, biome: 0, slot: FINALE }).plan).toBe("mega");
    expect(genKey(settings())).not.toBe(genKey(settings({ mega: 0 })));
  });
});

describe("a generated hole", () => {
  const room = roomOf(settings({ biome: 6 }), 0);
  for (const g of room.line!.filter((k) => k.kind === "roll").slice(0, 3)) room.boxes.push({ x: (g.from.x + g.to.x) / 2, y: g.from.y });
  const built = (over: Settings) => buildHole(settings({ biome: 6, ...over }), 0, "m:test:0", structuredClone(room));

  test("carries its proven line from the tee to the cup, and the way left only shrinks along it", () => {
    const c = built({});
    expect(c.line![0].from).toEqual(c.tee);
    expect(c.line!.at(-1)!.to).toEqual(c.cup);
    const left = alongLine(c.line!);
    const stops = c.line!.filter((g) => g.kind === "roll").map((g) => left(g.from.x, g.from.y));
    for (let i = 1; i < stops.length; i++) expect(stops[i]).toBeLessThan(stops[i - 1] + 1e-6);
    expect(toGo(c, worldOf(c))(c.cup.x, c.cup.y)).toBeLessThan(0.01);
  });

  test("stocked boxes keep their item whatever the number of boxes", () => {
    const most = stockedWith(built({}));
    expect(most.length).toBeGreaterThan(0);
    expect(stockedWith(built({ boxes: 1 }))).toEqual(most);
    expect(stockedWith(built({ boxes: 3 }))).toEqual(most);
    expect(built({ boxes: 1 }).boxes.length).toBeLessThan(built({}).boxes.length);
    expect(built({ boxes: 3 }).boxes.length).toBeGreaterThan(built({}).boxes.length);
  });

  test("an item switched off is never stocked or signed, and no boxes means neither", () => {
    const item = stockedWith(built({}))[0][1] as Power;
    const items = 2 ** POWERS.length - 1 - 2 ** POWERS.indexOf(item);
    const c = built({ items });
    expect(Object.values(c.wild!.stock!)).not.toContain(item);
    expect(c.wild!.signs!.map((k) => k.item)).not.toContain(item);
    const bare = built({ boxes: 0 });
    expect([bare.boxes, bare.wild!.stock, bare.wild!.signs]).toEqual([[], {}, []]);
  });

  test("fits easily in a stored document", () => {
    expect(JSON.stringify(room).length).toBeLessThan(200_000);
  });
}, 60_000);
