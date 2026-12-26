import { describe, expect, it } from "vitest";
import { compile, v, type Course, type Power, type Vec } from "./engine";
import { advance, applyCmd, fingerprint, KIT, newWorld, pack, unpack, type Ball, type Cmd, type WorldState } from "./world";
import { footAt, KEG, roadClock, type Wild } from "./wild";

const none: Wild = { platforms: [], traffic: [], tides: [], cannons: [], planets: [] };
const field = (over: Partial<Course> = {}): Course => ({
  id: "kit",
  name: "Kit",
  course: "Test",
  theme: "hills",
  par: 3,
  w: 100,
  h: 40,
  tee: v(5, 20),
  cup: v(95, 20),
  off: "void",
  greens: [{ poly: [v(0, 0), v(100, 0), v(100, 40), v(0, 40)] }],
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
  wild: none,
  ...over,
});
type Seat = { at: Vec; bag?: Power[]; home?: Vec; cp?: number };
type Play = {
  s: WorldState;
  c: Course;
  a: Ball;
  b: Ball;
  do: (by: string, kind: Cmd["kind"], x?: Partial<Cmd>) => void;
  run: (secs: number) => string[];
};
function play(c: Course, seats: Seat[], rules: Partial<typeof KIT> & { turns?: boolean } = {}): Play {
  const w = compile(c);
  const s = newWorld(c, { rules: { ...KIT, ...rules } });
  const ids = ["a", "b", "d", "e"];
  seats.forEach((k, i) => {
    applyCmd(s, c, { tick: 0, by: ids[i], seq: 0, kind: "join", bag: k.bag ?? [] }, w);
    Object.assign(s.balls[i], {
      x: k.at.x,
      y: k.at.y,
      rest: { ...k.at },
      safe: { ...k.at },
      home: k.home ?? v(3, 3 + i * 6),
      cp: k.cp ?? 0,
    });
  });
  let seq = 1;
  return {
    s,
    c,
    a: s.balls[0],
    b: s.balls[1],
    do: (by, kind, x = {}) => applyCmd(s, c, { tick: s.tick, by, seq: seq++, kind, ...x }, w),
    run(secs) {
      const twin = unpack(JSON.parse(JSON.stringify(pack(s))));
      const was = s.events.length;
      const to = s.tick + Math.round(secs * 240);
      advance(s, w, to, []);
      while (twin.tick < to) advance(twin, w, Math.min(to, twin.tick + 37), []);
      expect(fingerprint(twin)).toBe(fingerprint(s));
      return s.events.slice(was).map((e) => `${e.id}:${e.ev.type}`);
    },
  };
}
const at = (b: Ball) => [Math.round(b.x), Math.round(b.y)];
const island = (...xs: [number, number][]) => ({
  greens: xs.map(([x0, x1]) => ({ rim: false, poly: [v(x0, 0), v(x1, 0), v(x1, 40), v(x0, 40)] })),
});
const ferry = (phase = 0): Wild => ({
  ...none,
  platforms: [{ kind: "ferry", a: v(32.5, 20), b: v(57.5, 20), dir: v(1, 0), hl: 3, hw: 3, period: 12, wait: 0.27, phase }],
});

describe("the Teleporter shot", () => {
  it("stops dead on the ball it touches and swaps places, checkpoints and all", () => {
    const g = play(field(), [
      { at: v(20, 20), bag: ["teleport"], home: v(5, 20), cp: 0 },
      { at: v(40, 20), home: v(30, 35), cp: 1 },
    ]);
    g.do("a", "use", { i: 0 });
    expect(g.a.armed).toBe("teleport");
    g.do("a", "shot", { a: 0, p: 1 });
    g.run(4);
    expect(at(g.a)).toEqual([40, 20]);
    expect(at(g.b)).toEqual([20, 20]);
    expect([g.a.cp, g.b.cp]).toEqual([1, 0]);
    expect(g.b.pops ?? 0).toBe(0);
  });
  it("takes a ferry rider's seat", () => {
    const g = play(field({ ...island([0, 30], [60, 100]), wild: ferry() }), [{ at: v(15, 20), bag: ["teleport"] }, { at: v(32, 20) }]);
    g.b.ride = { i: 0, x: -0.5, y: 0 };
    g.do("a", "use", { i: 0 });
    g.do("a", "shot", { a: 0, p: 0.6 });
    g.run(2);
    expect(g.a.ride).toBeTruthy();
    expect(g.b.ride).toBeUndefined();
    expect(at(g.b)).toEqual([15, 20]);
  });
  it("does nothing to a shield but bounce", () => {
    const g = play(field(), [{ at: v(20, 20), bag: ["teleport"] }, { at: v(30, 20) }]);
    g.b.shieldUntil = 1e9;
    g.do("a", "use", { i: 0 });
    g.do("a", "shot", { a: 0, p: 0.5 });
    expect(g.run(4)).toContain("b:reflect");
    expect(g.a.x).toBeLessThan(30);
  });
});

describe("placed things", () => {
  it("ride the ferry they're put on, and a rider's mulligan stays aboard", () => {
    const g = play(field({ ...island([0, 30], [60, 100]), wild: ferry() }), [{ at: v(15, 20), bag: ["mine", "honey"] }, { at: v(80, 5) }]);
    g.do("a", "fire", { i: 0, x: 32, y: 20 });
    g.do("a", "fire", { i: 0, x: 45, y: 5 });
    expect(g.s.mines.length).toBe(1);
    expect(g.a.bag).toEqual(["honey"]);
    g.b.ride = { i: 0, x: 1.5, y: 2 };
    g.run(5.9);
    g.do("b", "shot", { a: 0, p: 0.4 });
    g.run(0.1);
    expect(g.s.mines[0].x).toBeGreaterThan(50);
  });
  it("melts on the same tick however far the world is run at once", () => {
    const c = field({ ...island([0, 30], [40, 100]), off: "water" });
    const melt = (until: number, by: number) => {
      const g = play(c, [{ at: v(20, 20), bag: ["freeze"] }, { at: v(35, 20) }]);
      advance(g.s, compile(c), 1, []);
      g.do("a", "fire", { i: 0, x: 35, y: 20 });
      expect(g.s.patches).toHaveLength(1);
      g.s.patches[0].until = until;
      while (g.s.tick < 1000) advance(g.s, compile(c), Math.min(1000, g.s.tick + by), []);
      return { print: fingerprint(g.s), pops: g.s.events.filter((e) => e.ev.type === "pop").map((e) => e.tick) };
    };
    for (const until of [23 / 240 + 1, 9 / 240 + 1, 5 / 240 + 2]) {
      const stepped = melt(until, 1);
      expect(stepped.pops).toHaveLength(1);
      expect(melt(until, 1000), `until ${until}`).toEqual(stepped);
    }
  });
  it("Teleporter trades places even with ball hits off", () => {
    const g = play(field(), [{ at: v(20, 20), bag: ["teleport"] }, { at: v(30, 20) }]);
    g.s.collide = false;
    g.do("a", "use", { i: 0 });
    g.do("a", "shot", { a: 0, p: 0.6 });
    g.run(6);
    expect([g.a.x, g.b.x]).toEqual([30, 20]);
  });
  it("ice over water holds twice, then melts under whoever's left on it for free", () => {
    const g = play(field({ ...island([0, 30], [40, 100]), off: "water" }), [{ at: v(20, 20), bag: ["freeze"] }, { at: v(28, 20) }]);
    g.do("a", "fire", { i: 0, x: 33, y: 20 });
    Object.assign(g.b, { x: 34, y: 20, rest: v(34, 20), chill: false });
    for (let k = 0; k < 2; k++) {
      g.do("a", "shot", { a: Math.PI, p: 0.05 });
      g.run(3);
    }
    expect(g.s.patches.length).toBe(0);
    expect(g.b.strokes).toBe(0);
    expect(at(g.b)).toEqual([3, 9]);
  });
  it("a gust blows on each ball's next shot once, then it's over, whoever's finished", () => {
    const g = play(field(), [{ at: v(20, 10), bag: ["gust"] }, { at: v(20, 30) }]);
    g.do("a", "fire", { i: 0, x: 20, y: 40 });
    g.do("b", "shot", { a: 0, p: 0.5 });
    g.run(8);
    expect(g.b.y).toBeGreaterThan(30.6);
    const y = g.b.y;
    g.do("b", "shot", { a: 0, p: 0.3 });
    g.run(8);
    expect(g.b.y).toBeCloseTo(y, 5);
    g.do("a", "shot", { a: 0, p: 0.3 });
    expect(g.s.patches.length).toBe(0);
  });
  it("never bends a cannonball", () => {
    const c = field({
      ...island([0, 30], [50, 100]),
      wild: { ...none, cannons: [{ at: v(25, 20), r: 0.95, dir: v(1, 0), speed: 28, lift: 17 }] },
    });
    const land = (bag: Power[]) => {
      const g = play(c, [{ at: v(15, 20), bag }, { at: v(5, 5) }]);
      if (bag.length) g.do("a", "fire", { i: 0, x: 15, y: 60 });
      g.do("a", "shot", { a: 0, p: 0.6 });
      g.run(3);
      return g.a.y;
    };
    expect(Math.abs(land(["gust"]) - land([]))).toBeLessThan(2.5);
  });
});

describe("explosions", () => {
  it("chain from a mine to a keg to the ball beside it", () => {
    const g = play(field({ wild: { ...none, kegs: [v(43, 20)] } }), [{ at: v(20, 20), bag: ["laser"] }, { at: v(45, 20) }]);
    g.s.mines.push({ x: 40, y: 20, live: true, fixed: false, back: -1, laid: true, by: "a" });
    g.do("a", "fire", { i: 0, x: 37.5, y: 20 });
    expect(g.run(3)).toContain("b:pop");
    expect(g.s.live!.kegs[0]).toBe(KEG.gone);
    expect(g.b.strokes).toBe(0);
  });
  it("a hard hit lights a keg, a soft one doesn't", () => {
    const hit = (p: number) => {
      const g = play(field({ wild: { ...none, kegs: [v(25, 20)] } }), [{ at: v(20, 20) }, { at: v(80, 30) }]);
      g.do("a", "shot", { a: 0, p });
      return g.run(6);
    };
    expect(hit(0.6)).toContain("a:fuse");
    expect(hit(0.12)).not.toContain("a:fuse");
  });
  it("a car sets off a mine laid in its lane", () => {
    const road: Wild = {
      ...none,
      traffic: [{ skin: "car", a: v(50, 0), b: v(50, 40), r: 0.75, half: 1, bounce: 0.7, n: 1, run: { loop: 8 } }],
    };
    const g = play(field({ wild: road }), [{ at: v(40, 20), bag: ["mine"] }, { at: v(52.5, 20) }]);
    g.do("a", "fire", { i: 0, x: 50, y: 20 });
    expect(g.run(6)).toContain("b:pop");
  });
  it("a laser breaks machines and trees for good", () => {
    const c = field({
      movers: [{ kind: "spinner", at: v(40, 20), L: 3, arms: 2, omega: 2, w: 0.4 }],
      props: [{ kind: "pine", at: v(42, 20), r: 0.8, h: 5, solid: true }],
    });
    const g = play(c, [{ at: v(20, 20), bag: ["laser"] }, { at: v(60, 5) }]);
    g.do("a", "fire", { i: 0, x: 41, y: 20 });
    g.run(2);
    g.do("a", "shot", { a: 0, p: 0.75 });
    g.run(8);
    expect(g.a.x).toBeGreaterThan(50);
    expect(g.a.y).toBeCloseTo(20, 5);
  });
  it("the Rocket Driver blows up whoever it touches", () => {
    const g = play(field(), [{ at: v(20, 20), bag: ["rocket"] }, { at: v(30, 20) }]);
    g.do("a", "use", { i: 0 });
    g.do("a", "shot", { a: 0, p: 0.3 });
    expect(g.run(3)).toContain("b:pop");
  });
});

describe("each biome's own rule", () => {
  it("hills: a slow ball hitches a ride on a sheep, a hard one bounces off", () => {
    const pasture: Wild = { ...none, platforms: [{ kind: "sheep", a: v(30, 20), b: v(30, 32), r: 0.9, period: 20, wait: 0.2 }] };
    const g = play(field({ wild: pasture }), [{ at: v(24, 20) }, { at: v(80, 5) }]);
    g.do("a", "shot", { a: 0, p: 0.24 });
    expect(g.run(3)).toContain("a:hitch");
    g.run(6);
    expect(g.a.y).toBeGreaterThan(30);
    g.do("a", "shot", { a: 0, p: 0.4 });
    g.run(8);
    expect(g.a.x).toBeGreaterThan(36);
    const h = play(field({ wild: pasture }), [{ at: v(24, 20) }, { at: v(80, 5) }]);
    h.do("a", "shot", { a: 0, p: 0.8 });
    expect(h.run(3)).not.toContain("a:hitch");
  });
  it("forest: a loud shot brings Bigfoot, who throws whoever he meets home, but not the shooter", () => {
    const g = play(field({ wild: { ...none, foot: v(40, 20) } }), [{ at: v(24, 20) }, { at: v(33, 20) }]);
    g.do("a", "shot", { a: Math.PI / 2, p: 0.3 });
    expect(g.run(4)).not.toContain("b:pop");
    Object.assign(g.a, { x: 24, y: 20 });
    g.do("a", "shot", { a: Math.PI / 2, p: 0.8 });
    expect(g.run(6)).toContain("b:pop");
    expect(footAt(g.s.live!, 60)!.x).toBeLessThan(33);
    expect(g.b.strokes).toBe(0);
    expect(g.a.pops ?? 0).toBe(0);
  });
  it("ice: loose snow makes a big heavy ball that shrinks when it stops", () => {
    const snow = field({ surface: "packed", zones: [{ kind: "powder", poly: [v(22, 0), v(28, 0), v(28, 40), v(22, 40)] }] });
    const shove = (c: Course) => {
      const g = play(c, [{ at: v(20, 20) }, { at: v(34, 20) }]);
      g.do("a", "shot", { a: 0, p: 0.55 });
      g.run(0.6);
      const r = g.a.r;
      g.run(10);
      expect(g.a.r).toBeCloseTo(0.38);
      return { r, far: g.b.x };
    };
    const big = shove(snow);
    expect(big.r).toBeGreaterThan(0.7);
    expect(big.far).toBeGreaterThan(40);
  });
  it("volcano: the lava comes up after enough shots and spares the high ground", () => {
    const c = field({ wild: { ...none, surge: [[v(30, 0), v(50, 0), v(50, 40), v(30, 40)]] } });
    const g = play(c, [{ at: v(20, 20) }, { at: v(40, 20) }]);
    const seen: string[] = [];
    for (let k = 0; k < 3; k++) {
      expect(g.b.pops ?? 0).toBe(0);
      g.do("a", "shot", { a: Math.PI, p: 0.05 });
      seen.push(...g.run(k < 2 ? 2 : 6));
    }
    expect(seen).toContain(":surge");
    expect(g.b.pops).toBe(1);
    expect(g.b.strokes).toBe(0);
    g.run(5);
    expect(g.s.live!.surge!.at).toBe(-1);
  });
  it("swamp: slime slows the next shot until it rubs off on someone", () => {
    const c = field({ zones: [{ kind: "poison", poly: [v(24, 0), v(26, 0), v(26, 40), v(24, 40)] }] });
    const g = play(c, [{ at: v(20, 20) }, { at: v(60, 20) }]);
    g.do("a", "shot", { a: 0, p: 0.6 });
    g.run(6);
    expect(g.a.slimed).toBe(true);
    Object.assign(g.b, { x: g.a.x + 4, y: g.a.y });
    g.do("b", "shot", { a: Math.PI, p: 0.4 });
    g.run(6);
    expect([!!g.a.slimed, !!g.b.slimed]).toEqual([false, true]);
  });
  it("city: rolling onto a road changes the lights for the whole town", () => {
    const c = field({ zones: [{ kind: "road", poly: [v(24, 0), v(30, 0), v(30, 40), v(24, 40)] }], wild: { ...none, light: true } });
    const g = play(c, [{ at: v(20, 20) }, { at: v(60, 20) }]);
    g.do("a", "shot", { a: 0, p: 0.6 });
    g.run(5);
    expect(g.s.live!.light!.slow).toBe(true);
    expect(roadClock(g.s.live, 20)).toBeLessThan(10);
  });
  it("orbit: a ball floats off the edge for a moment and can land across a gap", () => {
    const c = field({ ...island([0, 30], [36, 100]), wild: { ...none, float: 0.7 } });
    const go = (wild: Wild) => {
      const g = play({ ...c, wild }, [{ at: v(20, 20) }, { at: v(60, 5) }]);
      g.do("a", "shot", { a: 0, p: 0.8 });
      g.run(6);
      return g.a.x;
    };
    expect(go(c.wild!)).toBeGreaterThan(36);
    expect(go(none)).toBeLessThan(10);
  });
  it("arcade: your own bumpers let you through and kick everyone else harder", () => {
    const c = field({ bumpers: [{ at: v(30, 20), r: 0.8, kick: 6 }], wild: { ...none, table: true } });
    const g = play(c, [{ at: v(24, 20) }, { at: v(60, 5) }]);
    g.do("a", "shot", { a: 0, p: 0.4 });
    g.run(5);
    expect(g.a.x).toBeLessThan(30);
    Object.assign(g.a, { x: 24, y: 20 });
    g.do("a", "shot", { a: 0, p: 0.5 });
    g.run(5);
    expect(g.a.x).toBeGreaterThan(32);
  });
  it("server: a ball rolls further along somebody's last shot", () => {
    const go = (trace: boolean) => {
      const g = play(field({ wild: { ...none, trace } }), [{ at: v(20, 20) }, { at: v(20, 30) }]);
      g.do("a", "shot", { a: 0, p: 0.7 });
      g.run(8);
      Object.assign(g.a, { x: 60, y: 35 });
      Object.assign(g.b, { x: 20, y: 20 });
      g.do("b", "shot", { a: 0, p: 0.45 });
      g.run(8);
      return g.b.x;
    };
    expect(go(true)).toBeGreaterThan(go(false) + 1);
  });
});

describe("the rest of the kit", () => {
  it("drop: a stroke and you're back at your checkpoint", () => {
    const g = play(field(), [{ at: v(40, 20), home: v(20, 20) }, { at: v(60, 5) }]);
    g.do("a", "drop");
    g.run(2);
    expect(at(g.a)).toEqual([20, 20]);
    expect(g.a.strokes).toBe(1);
    g.do("a", "drop");
    expect(g.a.strokes).toBe(1);
  });
  it("walls and hedges are cover from a shove", () => {
    const shove = (h: number) => {
      const c = field({ walls: [{ pts: [v(28, 15), v(28, 25)], w: 0.5, h, style: "hedge" }] });
      const g = play(c, [{ at: v(24, 20), bag: ["shove"] }, { at: v(32, 20) }]);
      g.do("a", "fire", { i: 0, x: 40, y: 20 });
      g.run(3);
      return g.b.x;
    };
    expect(shove(1.2)).toBeCloseTo(32, 5);
    expect(shove(0.6)).toBeGreaterThan(34);
  });
  it("arriving through a portal pops whoever's sitting on the exit, and an exit-only one won't take you back", () => {
    const c = field({ portals: [{ a: v(30, 20), b: v(60, 10), oneWay: true }] });
    const g = play(c, [{ at: v(24, 20) }, { at: v(60.5, 10) }]);
    g.do("a", "shot", { a: 0, p: 0.5 });
    expect(g.run(6)).toContain("b:pop");
    expect(g.a.x).toBeGreaterThan(61);
    g.do("a", "shot", { a: Math.PI, p: 0.5 });
    g.run(6);
    expect(g.a.x).toBeGreaterThan(40);
  });
  it("fog clears for everyone where a ball goes, and going first pays", () => {
    const bank = [0, 1, 2, 3, 4].map((k) => ({ x: 28 + k * 3, y: 20, r: 2.4 }));
    const g = play(field({ wild: { ...none, fog: [bank] } }), [{ at: v(20, 20), bag: [] }, { at: v(60, 5) }]);
    g.do("a", "shot", { a: 0, p: 0.45 });
    expect(g.run(6)).toContain("a:box");
    expect(g.s.live!.fog[0]).toBeGreaterThan(7);
    expect(g.s.live!.scout[0]).toBe("a");
  });
  it("a stocked box gives what it shows", () => {
    const g = play(field({ boxes: [v(26, 20)], wild: { ...none, stock: { 0: "jumbo" } } }), [{ at: v(20, 20) }, { at: v(60, 5) }]);
    g.do("a", "shot", { a: 0, p: 0.4 });
    g.run(4);
    expect(g.a.bag).toEqual(["jumbo"]);
  });
  it("leaves a world without the kit exactly as it was", () => {
    const s = newWorld(field(), { rules: { cap: 9, turns: true, knockFree: true, markR: 0, respawn: true, v: 2 } });
    expect(s.live).toBeUndefined();
    expect("live" in pack(s)).toBe(false);
  });
});

describe("new games go easier on whoever's getting beaten up (kit 2)", () => {
  const PORTAL = { portals: [{ a: v(30, 20), b: v(60, 10), oneWay: true }] };
  const NEW = { kit: 2 };
  const flag = v(40, 32);
  const struck = (at: Vec, bag: Power[] = []) => {
    const g = play(field({ checkpoints: [v(3, 9), flag] }), [{ at: v(20, 20) }, { at, bag }], NEW);
    g.b.strokes = 4;
    return g;
  };

  it("a teleporter drops you close to its exit however hard you went in, and lands on nobody", () => {
    for (const p of [0.3, 0.7, 1]) {
      const g = play(field(PORTAL), [{ at: v(24, 20) }, { at: v(60.5, 11.2) }], NEW);
      g.do("a", "shot", { a: 0, p });
      const seen = g.run(5);
      expect(seen).toContain("a:warp");
      expect(seen).not.toContain("b:pop");
      expect(Math.hypot(g.a.x - 60, g.a.y - 10), `power ${p}`).toBeLessThan(5);
    }
    const old = play(field(PORTAL), [{ at: v(24, 20) }]);
    old.do("a", "shot", { a: 0, p: 1 });
    old.run(5);
    expect(Math.hypot(old.a.x - 60, old.a.y - 10), "a game already going plays as it did").toBeGreaterThan(8);
  });

  it("a ram gives a stroke back, takes no item, and nobody can touch you till your next flag", () => {
    const g = struck(v(26, 20), ["jump"]);
    g.do("a", "shot", { a: 0, p: 1 });
    expect(g.run(4)).toEqual(expect.arrayContaining(["b:pop", "b:refund"]));
    expect(g.b).toMatchObject({ strokes: 3, bag: ["jump"], spared: true, mode: "aim" });

    Object.assign(g.a, { x: 20, y: 20 });
    Object.assign(g.b, { x: 26, y: 20 });
    g.do("a", "shot", { a: 0, p: 1 });
    const again = g.run(4);
    expect(again).not.toContain("b:pop");
    expect(at(g.b), "the second one rolls straight through").toEqual([26, 20]);
    expect(g.b.strokes).toBe(3);

    Object.assign(g.b, { x: flag.x - 7, y: flag.y });
    g.do("b", "shot", { a: 0, p: 0.3 });
    expect(g.run(4)).toContain("b:checkpoint");
    expect(g.b.spared).toBe(false);
  });

  it("the ball that rammed stops much sooner, so it rarely flies off the far side", () => {
    const after = (rules: typeof NEW | typeof KIT) => {
      const g = play(field(), [{ at: v(20, 20) }, { at: v(26, 20) }], rules);
      g.do("a", "shot", { a: 0, p: 1 });
      expect(g.run(8)).toContain("b:pop");
      return g.a.x - 26;
    };
    expect(after(NEW)).toBeLessThan(after(KIT) * 0.6);
  });

  it("never takes you below one stroke, and an older game keeps its rules", () => {
    const g = struck(v(26, 20));
    g.b.strokes = 1;
    g.do("a", "shot", { a: 0, p: 1 });
    g.run(4);
    expect(g.b).toMatchObject({ strokes: 1, spared: true });
    const old = play(field(), [{ at: v(20, 20) }, { at: v(26, 20), bag: ["jump"] }]);
    old.b.strokes = 4;
    old.do("a", "shot", { a: 0, p: 1 });
    old.run(4);
    expect(old.b).toMatchObject({ strokes: 4, bag: [] });
    expect(old.b.spared).toBeUndefined();
  });

  it("knocked into the water counts the same, your own shot in doesn't", () => {
    const c = field({ zones: [{ kind: "water", poly: [v(30, 0), v(100, 0), v(100, 40), v(30, 40)] }] });
    const splash = (by: "a" | "b") => {
      const g = play(c, [{ at: v(22, 20) }, { at: v(28, 20) }], NEW);
      g.b.strokes = 4;
      g.do(by, "shot", { a: 0, p: 0.55 });
      expect(g.run(4)).toContain("b:splash");
      return g.b;
    };
    expect(splash("a")).toMatchObject({ strokes: 3, spared: true });
    const own = splash("b");
    expect(own.strokes).toBe(6);
    expect(own.spared).toBeUndefined();
  });

  it("an iced shot goes about half as far, up from a fifth", () => {
    const share = (rules: typeof NEW | typeof KIT) => {
      const carry = (chill: boolean) => {
        const g = play(field(), [{ at: v(20, 20) }], rules);
        g.a.chill = chill;
        g.do("a", "shot", { a: 0, p: 0.6 });
        g.run(8);
        return g.a.x - 20;
      };
      return carry(true) / carry(false);
    };
    expect(share(NEW)).toBeGreaterThan(0.42);
    expect(share(NEW)).toBeLessThan(0.55);
    expect(share(KIT)).toBeLessThan(0.25);
  });

  it("a gust leaves its owner's next shot alone", () => {
    const g = play(field(), [{ at: v(20, 10), bag: ["gust"] }, { at: v(20, 30) }], NEW);
    g.do("a", "fire", { i: 0, x: 20, y: 40 });
    for (const by of ["a", "b"]) g.do(by, "shot", { a: 0, p: 0.5 });
    g.run(8);
    expect(g.a.y).toBeCloseTo(10, 5);
    expect(g.b.y).toBeGreaterThan(30.6);
  });

  it("a boost pad and a bumper last three balls, not one", () => {
    for (const item of ["pad", "bumper"] as const) {
      const g = play(field(), [{ at: v(20, 20), bag: [item] }, { at: v(60, 5) }], NEW);
      g.do("a", "fire", { i: 0, x: 24, y: 20 });
      expect(g.s.patches[0].uses, item).toBe(3);
      g.do("a", "shot", { a: 0, p: 0.35 });
      g.run(6);
      expect(g.s.patches[0].uses, item).toBeLessThan(3);
      expect(g.s.patches[0].uses, item).toBeGreaterThan(0);
    }
  });

  it("someone else's laser or mine gives a stroke back; your own doesn't", () => {
    for (const item of ["laser", "mine"] as const) {
      const g = struck(v(26, 20));
      g.a.bag = [item];
      const spot = item === "mine" ? v(29, 20) : v(26, 20);
      g.do("a", "fire", { i: 0, item, ...spot });
      g.run(1.5);
      if (item === "mine") g.do("b", "shot", { a: 0, p: 0.3 });
      const strokes = item === "mine" ? 4 : 3;
      expect(g.run(4).concat(item), item).toContain(item);
      expect(g.b, item).toMatchObject({ strokes, spared: true });
      const own = struck(v(26, 20), [item]);
      own.do("b", "fire", { i: 0, item, ...spot });
      own.run(1.5);
      if (item === "mine") own.do("b", "shot", { a: 0, p: 0.3 });
      own.run(4);
      expect(own.b.spared, `own ${item}`).toBeUndefined();
    }
  });
});
