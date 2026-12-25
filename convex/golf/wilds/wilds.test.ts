import { describe, expect, it } from "vitest";
import { compile, v, type Course } from "../engine";
import { dcos, dsin, hyp } from "../dmath";
import { advance, applyCmd, fingerprint, newWorld, pack, unpack } from "../world";
import { drowns, tideLevel, type Leg } from "../wild";
import { WILD_BIOMES } from "./biomes";
import { brawl, winnableAfter } from "./brawl";
import { parOf, RHO } from "./board";
import { certify, checkLine, standAt } from "./certify";
import { draft, type Draft, type Plan } from "./compose";
import { joinWild } from "./join";
import { leaks } from "./leaks";

const PLANS: Plan[] = ["trail", "warp", "islands", "spiral", "mega"];
const winnable = (biome: string, plan: Plan, from = 1): Draft => {
  for (let seed = from; seed < from + 12; seed++) {
    const d = draft(seed, biome, plan, 1);
    if (d && !checkLine(d.course, d.legs) && typeof certify(d.course, d.legs) !== "string") return d;
  }
  throw new Error(`nothing winnable: ${biome} ${plan}`);
};
const flat = (over: Partial<Course>): Course => ({
  id: "flat",
  name: "Flat",
  course: "Test",
  theme: "hills",
  par: 2,
  w: 60,
  h: 20,
  tee: v(5, 10),
  cup: v(55, 10),
  off: "void",
  greens: [{ poly: [v(0, 0), v(60, 0), v(60, 20), v(0, 20)] }],
  zones: [],
  walls: [],
  blocks: [],
  props: [],
  bumpers: [],
  movers: [],
  portals: [],
  wells: [],
  lamps: [],
  boxes: [],
  wild: { platforms: [], traffic: [], tides: [], cannons: [], planets: [] },
  ...over,
});
const none = { platforms: [], traffic: [], tides: [], cannons: [], planets: [] };

describe("the generator", () => {
  it("builds the same hole from the same seed", () => {
    expect(JSON.stringify(draft(5, "volcano", "trail", 1)!.course)).toBe(JSON.stringify(draft(5, "volcano", "trail", 1)!.course));
  });
  it("allows a slip every five shots in its par", () => {
    expect([2, 4, 8, 12].map(parOf)).toEqual([2, 5, 10, 14]);
  });
  it("puts a mega map's flags no further apart than a long roll or two", () => {
    const lastStretch: number[] = [];
    for (const biome of ["hills", "desert", "server"]) {
      const { course, legs } = winnable(biome, "mega");
      const at = [course.tee, ...course.checkpoints!, course.cup].map((k) =>
        legs.reduce((n, g, i) => (hyp(g.to.x - k.x, g.to.y - k.y) < 1e-6 ? i + 1 : n), 0),
      );
      const rolls = at.slice(1).map((to, i) => legs.slice(at[i], to).filter((g) => g.kind === "roll").length);
      expect(Math.max(...rolls), `${biome}: ${rolls}`).toBeLessThanOrEqual(3);
      lastStretch.push(rolls.at(-1)!);
      expect(rolls.reduce((a, b) => a + b) / rolls.length, `${biome}: ${rolls}`).toBeLessThan(2);
    }
    expect(lastStretch, "one long roll from the last flag, unless the line gets there on a ride").toEqual([3, 1, 1]);
  }, 60_000);
  it("lays a different hole in every biome", () => {
    const shapes = WILD_BIOMES.map((b) => JSON.stringify(draft(3, b.key, "spiral", 1)!.course.greens));
    expect(new Set(shapes).size).toBe(WILD_BIOMES.length);
  }, 30_000);
  it("gives every small hole at least five boxes", () => {
    for (const b of WILD_BIOMES)
      for (const plan of ["trail", "islands", "warp", "spiral"] as const)
        expect(draft(2, b.key, plan, 1)?.course.boxes.length ?? 5, `${b.key} ${plan}`).toBeGreaterThanOrEqual(5);
  }, 60_000);
  it.each(PLANS)(
    "%s can be won from the edge of the circle round every checkpoint",
    (plan) => {
      const { course, legs } = winnable("hills", plan);
      const w = compile(course),
        sides = plan === "mega" ? 2 : 4;
      const starts = [0, ...course.checkpoints!.map((k) => legs.findIndex((g) => hyp(g.from.x - k.x, g.from.y - k.y) < 1e-6))];
      for (const at of starts)
        for (let k = 0; k < sides; k++) {
          const a = 0.4 + (k * Math.PI * 2) / sides;
          const off = v(dcos(a) * RHO * 0.98, dsin(a) * RHO * 0.98);
          expect(certify(course, legs, at, w, off, 333 * k), `leg ${at}, side ${k}`).toBeTypeOf("object");
        }
    },
    60_000,
  );
  it("signs only the shortcuts an item really makes", () => {
    const { course, skips } = winnable("swamp", "spiral");
    const signed = skips.filter((q) => q.item !== "portal");
    expect(course.wild!.signs!.length).toBe(signed.length);
    for (const s of skips) expect(s.saved).toBeGreaterThan(0);
    const stocked = Object.values(course.wild!.stock!);
    for (const s of signed) expect(stocked).toContain(s.item);
  }, 30_000);
});

describe("a crowd with items", () => {
  it.each(["volcano", "city", "desert", "server"])(
    "%s keeps its line whatever gets blown up, and everybody gets home",
    (biome) => {
      const { course, legs } = winnable(biome, "trail");
      for (const broken of ["bumpers", "props", "movers", "traffic"] as const)
        expect(winnableAfter(course, legs, broken), broken).toBe(true);
      const b = brawl(course, legs, 3, { turns: legs.length * 24 });
      expect(b.faults).toEqual([]);
      expect(b.finished).toBe(b.players);
    },
    60_000,
  );
});

describe("a marathon", () => {
  it.each([
    ["ice", "volcano", "trail"],
    ["orbit", "city", "warp"],
    ["swamp", "arcade", "mega"],
  ] as const)(
    "goes from %s into %s through the last cup",
    (was, next, plan) => {
      const old = winnable(was, "trail").course,
        room = winnable(next, plan);
      const course = joinWild(old, { ...room.course, line: room.legs })!,
        legs = course.line!;
      expect(typeof certify(course, legs)).toBe("object");
      expect(course.areas![0].theme).toBe(old.theme);
      expect(course.par).toBe(room.course.par + 1);
      const w = compile(course),
        s = standAt(course, course.tee);
      const p = certify(course, legs);
      if (typeof p === "string") throw new Error(p);
      applyCmd(s, course, { tick: 0, by: "me", seq: 1, kind: "shot", a: p.shots[0].a, p: p.shots[0].p }, w);
      advance(s, w, 240 * 8, []);
      expect(s.balls[0].home).toEqual(course.checkpoints![0]);
    },
    60_000,
  );
});

describe("moving ground", () => {
  const ferry = flat({
    greens: [{ poly: [v(0, 0), v(20, 0), v(20, 20), v(0, 20)] }, { poly: [v(40, 0), v(60, 0), v(60, 20), v(40, 20)] }],
    wild: {
      ...none,
      platforms: [{ kind: "ferry", a: v(21.5, 10), b: v(38.5, 10), dir: v(1, 0), hl: 2, hw: 2, period: 9, wait: 0.27, phase: 0 }],
    },
  });
  it("carries a resting ball, the same stepped as fast-forwarded and after a snapshot", () => {
    const w = compile(ferry);
    const ride = () => {
      const s = standAt({ ...ferry, tee: v(21.5, 10) }, v(21.5, 10), 0);
      applyCmd(s, ferry, { tick: 0, by: "me", seq: 1, kind: "shot", a: 0, p: 0.03 }, w);
      return s;
    };
    const jump = ride(),
      step = ride();
    advance(jump, w, 2400, []);
    for (let t = 1; t <= 2400; t++) advance(step, w, t, []);
    const saved = ride();
    advance(saved, w, 1000, []);
    const back = unpack(pack(saved));
    advance(back, w, 2400, []);
    expect(jump.balls[0].ride).toBeTruthy();
    expect(fingerprint(jump)).toBe(fingerprint(step));
    expect(fingerprint(back)).toBe(fingerprint(step));
  });
  it("drowns a ball the tide catches and nobody else", () => {
    const tide = { poly: [v(10, 0), v(30, 0), v(30, 20), v(10, 20)], ground: "lava" as const, period: 8, high: 0.42, phase: 0 };
    const c = flat({ wild: { ...none, tides: [tide] } });
    const w = compile(c);
    const wet = standAt(c, v(20, 10), 1600),
      dry = standAt(c, v(45, 10), 1600);
    expect(drowns(tide, 1600 / 240)).toBe(false);
    advance(wet, w, 1600 + 240 * 5, []);
    advance(dry, w, 1600 + 240 * 5, []);
    expect(wet.events.some((e) => e.ev.type === "pop")).toBe(true);
    expect(dry.events.some((e) => e.ev.type === "pop")).toBe(false);
    expect(tideLevel(tide, 8 * 0.3)).toBe(1);
  });
  it("lets a ball roll through poison but not stop in it", () => {
    const c = flat({ zones: [{ kind: "poison", poly: [v(12, 0), v(18, 0), v(18, 20), v(12, 20)] }] });
    const w = compile(c);
    const go = (p: number) => {
      const s = newWorld(c, { rules: { cap: 99, turns: false, knockFree: false, markR: 0, respawn: true } });
      applyCmd(s, c, { tick: 0, by: "me", seq: 0, kind: "join" }, w);
      applyCmd(s, c, { tick: 0, by: "me", seq: 1, kind: "shot", a: 0, p }, w);
      advance(s, w, 240 * 12, []);
      return s;
    };
    expect(go(0.75).balls[0].x).toBeGreaterThan(18);
    expect(go(0.4).events.some((e) => e.ev.type === "splash")).toBe(true);
  });
  it("fires a cannon the same way every time", () => {
    const c = flat({ cup: v(55, 2), wild: { ...none, cannons: [{ at: v(15, 10), r: 0.95, dir: v(1, 0), speed: 18, lift: 15 }] } });
    const w = compile(c);
    const land = (p: number) => {
      const s = standAt(c, v(5, 10));
      applyCmd(s, c, { tick: 0, by: "me", seq: 1, kind: "shot", a: 0, p }, w);
      advance(s, w, 240 * 15, []);
      return s.balls[0].x;
    };
    expect(land(0.5)).toBeGreaterThan(30);
    expect(Math.abs(land(0.5) - land(0.8))).toBeLessThan(0.2);
  });
});

describe("accidental shortcuts", () => {
  const legs = [
    [v(5, 5), v(60, 5)],
    [v(60, 5), v(60, 45)],
    [v(60, 45), v(5, 45)],
  ].map(([from, to]) => ({ kind: "roll", piece: "test", from, to }) as Leg);
  const horseshoe = { off: "void" as const, w: 65, h: 50, tee: v(5, 5), cup: v(5, 45) };

  it("a hole you can cross straight to its last stretch is refused, one with a real gulf isn't", () => {
    const open = flat({ ...horseshoe, greens: [{ rim: false, poly: [v(0, 0), v(65, 0), v(65, 50), v(0, 50)] }] });
    expect(leaks(open, legs)).toBe(true);
    const strip = (x0: number, y0: number, x1: number, y1: number) => ({ rim: false, poly: [v(x0, y0), v(x1, y0), v(x1, y1), v(x0, y1)] });
    const gulf = flat({ ...horseshoe, greens: [strip(0, 0, 65, 10), strip(55, 9, 65, 41), strip(0, 40, 65, 50)] });
    expect(leaks(gulf, legs)).toBe(false);
  });
});
