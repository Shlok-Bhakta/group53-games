import { describe, expect, test } from "vitest";
import {
  blast,
  canShoot,
  compile,
  groundAt,
  groundUnder,
  HAZARDS,
  landable,
  ICE_S,
  poseOf,
  LEGACY_POWERS,
  rng,
  SOLO_POWERS,
  standable,
  type Power,
} from "./engine";
import { datan, datan2, dcos, dexp, dlog, dpow, dsin, hyp } from "./dmath";
import { buildHole } from "./build";
import { courseOf, worldOf } from "./holes";
import { SANDBOX } from "./sandbox";
import {
  advance,
  applyCmd,
  BOX_BACK,
  carryOf,
  cmdOrder,
  fingerprint,
  MINE_BACK,
  newWorld,
  pack,
  quiet,
  REACH,
  STORM,
  stepWorld,
  TPS,
  unpack,
  withPending,
  type Cmd,
  type Packed,
  type Pending,
  type WorldState,
} from "./world";

const W = compile(SANDBOX);
const at = (s: WorldState, id: string) => s.balls.find((b) => b.id === id)!;
const angleTo = (s: WorldState, id: string, x: number, y: number) => datan2(y - at(s, id).y, x - at(s, id).x);

function script(): Cmd[] {
  let seq = 0;
  const c = (tick: number, by: string, kind: Cmd["kind"], extra: Partial<Cmd> = {}): Cmd => ({ tick, by, seq: seq++, kind, ...extra });
  return [
    c(0, "ann", "join"),
    c(5, "bo", "join"),
    c(9, "cy", "join"),
    c(20, "ann", "shot", { a: -1.5707963267948966, p: 0.62 }),
    c(24, "bo", "shot", { a: 3.0, p: 0.4 }),
    c(30, "cy", "shot", { a: -2.2, p: 0.95 }),
    c(TPS * 6, "ann", "shot", { a: 0.4, p: 0.8 }),
    c(TPS * 6 + 3, "bo", "shot", { a: -1.2, p: 1 }),
    c(TPS * 7, "cy", "shot", { a: -0.3, p: 0.7 }),
  ];
}

function run(to: number, chunks?: number[]) {
  const s = newWorld(SANDBOX);
  const cmds = script().sort(cmdOrder);
  if (!chunks) advance(s, W, to, cmds);
  else {
    let k = 0;
    while (s.tick < to) advance(s, W, Math.min(to, s.tick + chunks[k++ % chunks.length]), cmds);
  }
  return s;
}

describe("portable math", () => {
  test("matches Math to within a hair, everywhere a game goes", () => {
    const r = rng(7);
    for (let i = 0; i < 5000; i++) {
      const x = (r() - 0.5) * 60;
      expect(Math.abs(dsin(x) - Math.sin(x))).toBeLessThan(1e-13);
      expect(Math.abs(dcos(x) - Math.cos(x))).toBeLessThan(1e-13);
      const y = (r() - 0.5) * 40,
        z = (r() - 0.5) * 40;
      expect(Math.abs(datan2(y, z) - Math.atan2(y, z))).toBeLessThan(1e-13);
      expect(Math.abs(hyp(y, z) - Math.hypot(y, z))).toBeLessThan(1e-12);
      const p = r() * 3;
      expect(Math.abs(dpow(p, 0.6) - p ** 0.6)).toBeLessThan(1e-12);
      expect(Math.abs(dexp(y / 4) - Math.exp(y / 4)) / Math.exp(y / 4)).toBeLessThan(1e-13);
      expect(Math.abs(dlog(p + 0.01) - Math.log(p + 0.01))).toBeLessThan(1e-13);
    }
    expect(datan2(0, 0)).toBe(0);
    expect(datan2(1, 0)).toBeCloseTo(Math.PI / 2, 15);
    expect(datan2(0, -1)).toBeCloseTo(Math.PI, 15);
    expect(Math.abs(datan(1e9) - Math.atan(1e9))).toBeLessThan(1e-15);
  });
});

describe("the world", () => {
  test("a scripted game always ends the same way (pinned)", () => {
    const s = run(TPS * 14);
    expect(s.balls.map((b) => b.id)).toEqual(["ann", "bo", "cy"]);
    expect(fingerprint(s)).toBe(PINNED);
  });

  test("running in one go or in any pieces comes out the same", () => {
    const whole = run(TPS * 14);
    for (const chunks of [[1], [7, 13, 240], [500], [3, 1000, 2]]) expect(fingerprint(run(TPS * 14, chunks))).toBe(fingerprint(whole));
  });

  test("a stored snapshot picks up exactly where it left off", () => {
    const cmds = script().sort(cmdOrder);
    const straight = newWorld(SANDBOX);
    advance(straight, W, TPS * 14, cmds);
    for (const cut of [25, TPS * 2 + 17, TPS * 6 + 1, TPS * 9]) {
      const s = newWorld(SANDBOX);
      advance(s, W, cut, cmds);
      const back = unpack(JSON.parse(JSON.stringify(pack(s))));
      advance(back, W, TPS * 14, cmds);
      expect(fingerprint(back)).toBe(fingerprint(straight));
      expect(pack(back)).toEqual(pack(straight));
    }
  });

  test("commands land in the same order however they arrive", () => {
    const shuffled = script().reverse().sort(cmdOrder);
    const s = newWorld(SANDBOX);
    advance(s, W, TPS * 14, shuffled);
    expect(fingerprint(s)).toBe(fingerprint(run(TPS * 14)));
  });

  test("an idle world catches up a day in no time", () => {
    const s = newWorld(SANDBOX);
    const t0 = performance.now();
    advance(s, W, TPS * 60 * 60 * 24, script().sort(cmdOrder));
    expect(performance.now() - t0).toBeLessThan(10_000);
    expect(s.balls.every((b) => b.mode === "aim")).toBe(true);
  }, 30_000);

  test("everyone starts on their own tee", () => {
    const s = newWorld(SANDBOX);
    for (const id of ["a", "b", "c", "d", "e", "f", "g", "h"]) applyCmd(s, SANDBOX, { tick: 0, by: id, seq: 0, kind: "join" });
    applyCmd(s, SANDBOX, { tick: 0, by: "a", seq: 1, kind: "join" });
    expect(s.balls).toHaveLength(8);
    for (let i = 0; i < 8; i++)
      for (let j = i + 1; j < 8; j++) expect(hyp(s.balls[i].x - s.balls[j].x, s.balls[i].y - s.balls[j].y)).toBeGreaterThan(1.4);
  });
});

describe("players affect each other", () => {
  function two(collide: boolean) {
    const s = newWorld(SANDBOX, { collide });
    applyCmd(s, SANDBOX, { tick: 0, by: "a", seq: 0, kind: "join" });
    applyCmd(s, SANDBOX, { tick: 0, by: "b", seq: 0, kind: "join" });
    const b = at(s, "b");
    const cmds: Cmd[] = [{ tick: 10, by: "a", seq: 1, kind: "shot", a: angleTo(s, "a", b.x, b.y), p: 0.5 }];
    const from = { x: b.x, y: b.y };
    advance(s, W, TPS * 6, cmds);
    return { s, moved: hyp(at(s, "b").x - from.x, at(s, "b").y - from.y) };
  }

  test("a ball knocks into another, and the other one rolls", () => {
    const { s, moved } = two(true);
    expect(moved).toBeGreaterThan(1);
    expect(s.balls.every((b) => b.mode === "aim")).toBe(true);
  });

  test("with ball hits off, balls roll through each other", () => {
    expect(two(false).moved).toBe(0);
  });

  test("an Orbital Laser throws someone else's ball", () => {
    const s = newWorld(SANDBOX);
    applyCmd(s, SANDBOX, { tick: 0, by: "a", seq: 0, kind: "join" });
    applyCmd(s, SANDBOX, { tick: 0, by: "b", seq: 0, kind: "join" });
    at(s, "a").bag.push("laser");
    const b = at(s, "b");
    const from = { x: b.x, y: b.y };
    advance(s, W, TPS * 1.5, [{ tick: 5, by: "a", seq: 1, kind: "fire", i: 0, x: b.x + 0.5, y: b.y }]);
    expect(hyp(at(s, "b").x - from.x, at(s, "b").y - from.y)).toBeGreaterThan(1);
    expect(at(s, "a").bag).toEqual([]);
  });

  function hit(power: number, setup: (s: WorldState) => void = () => {}) {
    const s = newWorld(SANDBOX);
    applyCmd(s, SANDBOX, { tick: 0, by: "a", seq: 0, kind: "join" });
    applyCmd(s, SANDBOX, { tick: 0, by: "b", seq: 0, kind: "join" });
    at(s, "b").bag.push("jump", "brake");
    setup(s);
    const b = at(s, "b");
    advance(s, W, TPS * 6, [{ tick: 10, by: "a", seq: 1, kind: "shot", a: angleTo(s, "a", b.x, b.y), p: power }]);
    return s;
  }

  test("a hard hit steals an item, and both players hear about it", () => {
    const s = hit(0.6);
    expect(at(s, "a").bag).toHaveLength(1);
    expect(at(s, "b").bag).toHaveLength(1);
    const took = s.events.find((e) => e.ev.type === "steal" && e.id === "a")?.ev;
    const lost = s.events.find((e) => e.ev.type === "robbed" && e.id === "b")?.ev;
    expect(took && "item" in took && took.item).toBe(at(s, "a").bag[0]);
    expect(lost && "item" in lost && lost.item).toBe(at(s, "a").bag[0]);
  });

  test("a soft tap, a full bag or an Electromagnet steals nothing", () => {
    expect(at(hit(0.12), "b").bag).toHaveLength(2);
    expect(
      at(
        hit(0.6, (s) => at(s, "a").bag.push("ghost", "ghost", "ghost")),
        "b",
      ).bag,
    ).toHaveLength(2);
    expect(
      at(
        hit(0.6, (s) => (at(s, "b").shieldUntil = 1e9)),
        "b",
      ).bag,
    ).toHaveLength(2);
  });

  test("a Rail Gun shoves anyone on its line", () => {
    const s = newWorld(SANDBOX);
    applyCmd(s, SANDBOX, { tick: 0, by: "a", seq: 0, kind: "join" });
    applyCmd(s, SANDBOX, { tick: 0, by: "b", seq: 0, kind: "join" });
    at(s, "a").bag.push("railgun");
    const b = at(s, "b");
    const from = { x: b.x, y: b.y };
    advance(s, W, TPS * 0.6, [{ tick: 5, by: "a", seq: 1, kind: "fire", i: 0, x: b.x, y: b.y }]);
    expect(hyp(at(s, "b").x - from.x, at(s, "b").y - from.y)).toBeGreaterThan(1);
  });
});

describe("the map keeps itself going", () => {
  test("an opened box comes back", () => {
    const s = newWorld(SANDBOX);
    applyCmd(s, SANDBOX, { tick: 0, by: "a", seq: 0, kind: "join" });
    const box = SANDBOX.boxes[2];
    advance(s, W, TPS * 8, [{ tick: 3, by: "a", seq: 1, kind: "shot", a: angleTo(s, "a", box.x, box.y), p: 0.45 }]);
    expect(s.boxes[2]).toBe(true);
    expect(at(s, "a").bag).toHaveLength(1);
    advance(s, W, s.boxBack[2] + 1, []);
    expect(s.boxes[2]).toBe(false);
    expect(s.boxBack[2]).toBe(-1);
    expect(BOX_BACK).toBe(20 * TPS);
  });

  test("the map's mines re-arm; dropped ones are gone once they go off", () => {
    const s = newWorld(SANDBOX);
    applyCmd(s, SANDBOX, { tick: 0, by: "a", seq: 0, kind: "join" });
    const a = at(s, "a");
    a.bag.push("mine");
    advance(s, W, TPS * 6, [
      { tick: 2, by: "a", seq: 1, kind: "fire", i: 0, x: a.x, y: a.y - 4 },
      { tick: 4, by: "a", seq: 2, kind: "shot", a: -Math.PI / 2, p: 0.35 },
    ]);
    expect(s.mines).toHaveLength(SANDBOX.mines!.length);
    s.mines[0].live = false;
    advance(s, W, s.tick + 2, []);
    expect(s.mines[0].back).toBeGreaterThan(s.tick);
    advance(s, W, s.tick + MINE_BACK, []);
    expect(s.mines[0].live).toBe(true);
  });

  test("sinking one puts you back on a tee and counts it", () => {
    const s = newWorld(SANDBOX);
    applyCmd(s, SANDBOX, { tick: 0, by: "a", seq: 0, kind: "join" });
    const a = at(s, "a");
    const cup = SANDBOX.cups![2];
    Object.assign(a, { x: cup.x + 1.5, y: cup.y, rest: { x: cup.x + 1.5, y: cup.y } });
    advance(s, W, TPS * 5, [{ tick: 1, by: "a", seq: 1, kind: "shot", a: Math.PI, p: 0.22 }]);
    expect(at(s, "a").holes).toBe(1);
    expect(at(s, "a").mode).toBe("aim");
    expect(hyp(at(s, "a").x - cup.x, at(s, "a").y - cup.y)).toBeGreaterThan(10);
  });
});

function crowd(ids: string[], items: Record<string, Power[]> = {}, xs = ids.map((_, i) => 40 + i * 6)) {
  const s = newWorld(SANDBOX);
  ids.forEach((id, i) => {
    applyCmd(s, SANDBOX, { tick: 0, by: id, seq: 0, kind: "join" });
    const b = at(s, id);
    Object.assign(b, { x: xs[i], y: 61, rest: { x: xs[i], y: 61 }, bag: items[id] ?? [] });
  });
  return s;
}
const moved = (s: WorldState, id: string, from: { x: number; y: number }) => hyp(at(s, id).x - from.x, at(s, id).y - from.y);
const evs = (s: WorldState, type: string, id?: string) => s.events.filter((e) => e.ev.type === type && (id === undefined || e.id === id));
let seq = 100;
const cmd = (tick: number, by: string, kind: Cmd["kind"], extra: Partial<Cmd> = {}): Cmd => ({ tick, by, seq: seq++, kind, ...extra });

describe("the item pool", () => {
  const RETIRED: Power[] = ["coffee", "cart", "smoke", "horn", "flash", "elephant"];

  test("old holes' boxes give the twenty items they always did, and none of the ones that were cut", () => {
    expect(LEGACY_POWERS).toHaveLength(20);
    for (const p of RETIRED) expect(LEGACY_POWERS).not.toContain(p);
    expect(new Set(LEGACY_POWERS).size).toBe(LEGACY_POWERS.length);
    for (const p of SOLO_POWERS) expect(LEGACY_POWERS).toContain(p);
  });

  const drawn = (lucky: boolean) => {
    const hole = courseOf("plains-1")!;
    const w = worldOf(hole);
    const got: Power[] = [];
    for (let k = 0; k < 150; k++) {
      const s = newWorld(hole, { rules: { cap: 9, turns: false, knockFree: true, markR: 0, behind: lucky ? [`p${k}`] : [] } });
      applyCmd(s, hole, { tick: 0, by: `p${k}`, seq: 0, kind: "join" });
      const b = at(s, `p${k}`);
      Object.assign(b, { x: hole.boxes[0].x, y: hole.boxes[0].y + 2, vx: 0, vy: -6, mode: "roll" });
      for (let i = 0; i < TPS && b.bag.length === 0; i++) stepWorld(s, w);
      got.push(b.bag[0]);
    }
    return got;
  };
  const SABOTAGE: Power[] = ["missile", "swap", "laser", "storm", "freeze", "railgun", "pistol"];
  const share = (items: Power[]) => items.filter((p) => SABOTAGE.includes(p)).length / items.length;

  test("whoever's trailing draws catch-up items far more often", () => {
    const even = drawn(false),
      behind = drawn(true);
    expect(even.every(Boolean) && behind.every(Boolean)).toBe(true);
    expect(share(behind)).toBeGreaterThan(share(even) + 0.12);
    expect(new Set(even).size).toBeGreaterThan(12);
  });

  test("Swap trades places with the ball nearest the cup, and only if it's ahead", () => {
    const s = crowd(["a", "b", "c"], { a: ["swap"] }, [52, 40, 46]);
    advance(s, W, 30, [cmd(5, "a", "use", { i: 0 })]);
    expect([at(s, "a").x, at(s, "b").x, at(s, "c").x]).toEqual([40, 52, 46]);
    expect(at(s, "a").bag).toEqual([]);
    expect(at(s, "b").rest).toEqual({ x: 52, y: 61 });
    const ahead = crowd(["a", "b"], { a: ["swap"] }, [40, 52]);
    advance(ahead, W, 30, [cmd(5, "a", "use", { i: 0 })]);
    expect([at(ahead, "a").x, at(ahead, "b").x]).toEqual([40, 52]);
    expect(at(ahead, "a").bag).toEqual(["swap"]);
    expect(evs(ahead, "fizzle", "a")).toHaveLength(1);
  });

  test("an Electromagnet on the ball nearest the cup makes a Swap fizzle, and it stays in the bag", () => {
    const s = crowd(["a", "b", "c"], { a: ["swap"], b: ["shield"] }, [52, 40, 46]);
    advance(s, W, 30, [cmd(2, "b", "use", { i: 0 }), cmd(5, "a", "use", { i: 0 })]);
    expect([at(s, "a").x, at(s, "b").x, at(s, "c").x]).toEqual([52, 40, 46]);
    expect(at(s, "a").bag).toEqual(["swap"]);
    expect(evs(s, "fizzle", "a")).toHaveLength(1);
  });

  test("a course stored with the old items never hands out one that was cut", () => {
    const hole = { ...courseOf("plains-1")!, id: "old-pool", powers: ["coffee", "horn", "jump"] as Power[] };
    const w = compile(hole);
    for (let k = 0; k < 40; k++) {
      const s = newWorld(hole);
      applyCmd(s, hole, { tick: 0, by: `p${k}`, seq: 0, kind: "join" });
      const b = at(s, `p${k}`);
      Object.assign(b, { x: hole.boxes[0].x, y: hole.boxes[0].y + 2, vx: 0, vy: -6, mode: "roll" });
      for (let i = 0; i < TPS && b.bag.length === 0; i++) stepWorld(s, w);
      expect(b.bag).toEqual(["jump"]);
    }
  });
});

describe("Super Battle Golf's items, on other players", () => {
  test("a Rocket Launcher homes in on the nearest player and throws them", () => {
    const s = crowd(["a", "b", "c"], { a: ["missile"] }, [40, 50, 70]);
    advance(s, W, TPS * 2, [cmd(5, "a", "use", { i: 0 })]);
    expect(at(s, "a").bag).toEqual([]);
    expect(evs(s, "missile", "a")).toHaveLength(1);
    expect(evs(s, "mine", "b")).toHaveLength(1);
    expect(evs(s, "mine", "c")).toHaveLength(0);
    expect(s.missiles).toEqual([]);
  });

  test("a Rocket Launcher with nobody about stays in the bag", () => {
    const s = crowd(["a"], { a: ["missile"] });
    advance(s, W, 30, [cmd(5, "a", "use", { i: 0 })]);
    expect(at(s, "a").bag).toEqual(["missile"]);
  });

  test("an Electromagnet pops missiles and shrugs off lasers", () => {
    const s = crowd(["a", "b"], { a: ["missile", "laser"], b: ["shield"] });
    const from = { x: at(s, "b").x, y: at(s, "b").y };
    advance(s, W, TPS * 3, [
      cmd(2, "b", "use", { i: 0 }),
      cmd(5, "a", "use", { i: 0 }),
      cmd(8, "a", "fire", { i: 0, x: from.x, y: from.y }),
    ]);
    expect(evs(s, "shield", "b")).toHaveLength(1);
    expect(evs(s, "fizzle", "b")).toHaveLength(1);
    expect(moved(s, "b", from)).toBe(0);
  });

  test("an Air Horn rattles everyone close: their next putt overshoots", () => {
    const putt = (horn: boolean) => {
      const s = crowd(["a", "b", "c"], { a: horn ? ["horn"] : [] }, [40, 46, 40 + REACH + 8]);
      advance(s, W, TPS * 6, [cmd(2, "a", "use", { i: 0 }), cmd(10, "b", "shot", { a: 0, p: 0.3 })]);
      return { s, x: at(s, "b").x };
    };
    const quiet = putt(false),
      loud = putt(true);
    expect(loud.x - 46).toBeGreaterThan((quiet.x - 46) * 1.3);
    expect(at(loud.s, "b").rattled).toBe(false);
    expect(at(loud.s, "c").rattled).toBe(false);
  });

  test("a Flash Camera blinds everyone close for a moment", () => {
    const s = crowd(["a", "b", "c"], { a: ["flash"] }, [40, 46, 40 + REACH + 8]);
    advance(s, W, 10, [cmd(2, "a", "use", { i: 0 })]);
    expect(at(s, "b").blindUntil).toBeGreaterThan(at(s, "b").t + 3);
    expect(at(s, "c").blindUntil).toBe(0);
  });

  test("a Dueling Pistol knocks the first ball on its line and stuns it", () => {
    const s = crowd(["a", "b", "c"], { a: ["pistol"] }, [40, 46, 52]);
    const b0 = { x: 46, y: 61 },
      c0 = { x: 52, y: 61 };
    advance(s, W, 30, [cmd(2, "a", "fire", { i: 0, x: 60, y: 61 }), cmd(20, "b", "shot", { a: 3, p: 0.5 })]);
    expect(evs(s, "tracer", "a")).toHaveLength(1);
    expect(moved(s, "b", b0)).toBeGreaterThan(0);
    expect(at(s, "b").stunUntil).toBeGreaterThan(at(s, "b").t);
    expect(at(s, "b").strokes).toBe(0);
    expect(moved(s, "c", c0)).toBeLessThan(1);
  });

  test("the Elephant Gun hits harder and kicks the shooter backwards", () => {
    const s = crowd(["a", "b"], { a: ["elephant"] }, [44, 50]);
    advance(s, W, 40, [cmd(2, "a", "fire", { i: 0, x: 60, y: 61 })]);
    expect(at(s, "a").x).toBeLessThan(44);
    expect(at(s, "b").x).toBeGreaterThan(51);
  });

  test("a Freeze Bomb freezes balls where it lands and turns water to ice for a while", () => {
    const s = crowd(["a", "b"], { a: ["freeze"] });
    const b = at(s, "b");
    advance(s, W, 10, [cmd(2, "a", "fire", { i: 0, x: b.x, y: b.y }), cmd(6, "b", "shot", { a: 0, p: 0.5 })]);
    expect(b.frozenUntil).toBeGreaterThan(b.t);
    expect(b.mode).toBe("aim");
    expect(b.strokes).toBe(0);
    const t2 = newWorld(SANDBOX);
    applyCmd(t2, SANDBOX, { tick: 0, by: "a", seq: 0, kind: "join" });
    const a2 = at(t2, "a");
    a2.bag = ["freeze"];
    advance(t2, W, 3, [cmd(1, "a", "fire", { i: 0, x: 42, y: 45 })]);
    const probe = { ...a2, x: 42, y: 45 };
    expect(groundUnder(W, probe, { x: 42, y: 45 })).toBe("ice");
    advance(t2, W, 3 + TPS * (ICE_S + 1), []);
    expect(groundUnder(W, { ...a2, t: a2.t + ICE_S + 2 }, { x: 42, y: 45 })).toBe("water");
    expect(t2.patches).toEqual([]);
  });

  test("a Thunderstorm drops bolts under its cloud, then clears", () => {
    const s = crowd(["a", "b"], { a: ["storm"] });
    advance(s, W, TPS * (STORM.life + 1), [cmd(2, "a", "fire", { i: 0, x: 46, y: 61 })]);
    expect(evs(s, "bolt").length).toBeGreaterThanOrEqual(7);
    for (const e of evs(s, "bolt")) expect(hyp(e.ev.x - 46, e.ev.y - 61)).toBeLessThanOrEqual(STORM.r);
    expect(s.storms).toEqual([]);
  });

  test("Honey slows anything rolling through it", () => {
    const roll = (honey: boolean) => {
      const s = crowd(["a", "b"], { a: honey ? ["honey"] : [] }, [36, 60]);
      advance(s, W, TPS * 6, [cmd(2, "a", "fire", { i: 0, x: 48, y: 61 }), cmd(5, "b", "shot", { a: Math.PI, p: 0.5 })]);
      return at(s, "b").x;
    };
    expect(roll(true)).toBeGreaterThan(roll(false) + 2);
  });

  test("Coffee lets you putt again while still rolling", () => {
    const s = crowd(["a"], { a: ["coffee"] });
    advance(s, W, TPS, [cmd(2, "a", "use", { i: 0 }), cmd(5, "a", "shot", { a: 0, p: 0.4 }), cmd(60, "a", "shot", { a: -1.2, p: 0.4 })]);
    expect(at(s, "a").strokes).toBe(2);
  });
});

test("strokes never stop you putting in the open world, however many pile up", () => {
  const s = crowd(["a"]);
  at(s, "a").strokes = 25;
  advance(s, W, TPS * 3, [cmd(1, "a", "shot", { a: 0, p: 0.3 })]);
  expect(at(s, "a").x).toBeGreaterThan(41);
  expect(at(s, "a").strokes).toBe(26);
});

describe("the board fights back", () => {
  test("the spinning bar shoves a ball parked in its way", () => {
    const s = crowd(["a"]);
    const spin = SANDBOX.movers.find((m) => m.kind === "spinner")!;
    if (spin.kind !== "spinner") throw new Error();
    Object.assign(at(s, "a"), { x: spin.at.x + 2, y: spin.at.y, rest: { x: spin.at.x + 2, y: spin.at.y } });
    advance(s, W, TPS * 4, []);
    expect(moved(s, "a", { x: spin.at.x + 2, y: spin.at.y })).toBeGreaterThan(0.5);
  });

  test("a ball on the ice rink slides much further than on grass", () => {
    const slide = (y: number, x = 20.5) => {
      const s = crowd(["a"], {}, [x]);
      Object.assign(at(s, "a"), { y, rest: { x, y } });
      advance(s, W, TPS * 3, [cmd(1, "a", "shot", { a: 0, p: 0.18 })]);
      return at(s, "a").x - x;
    };
    expect(slide(35.5)).toBeGreaterThan(slide(61, 40) * 1.5);
  });

  test("snapshots from before these items still load", () => {
    const s = crowd(["a", "b"]);
    const old = pack(s) as Partial<Packed>;
    delete old.patches;
    delete old.missiles;
    delete old.storms;
    for (const b of old.balls! as Record<string, unknown>[])
      for (const k of ["shieldUntil", "frozenUntil", "stunUntil", "blindUntil", "coffeeUntil", "rattled"]) delete b[k];
    const back = unpack(JSON.parse(JSON.stringify(old)));
    advance(back, W, TPS * 3, [cmd(1, "a", "shot", { a: 0, p: 0.3 })]);
    expect(at(back, "a").x).toBeGreaterThan(41);
  });
});

describe("off the ground", () => {
  const hole = courseOf("plains-1")!;
  const WH = worldOf(hole);
  const flying = (x: number, y: number, vx: number, vy: number) => {
    const s = newWorld(hole);
    applyCmd(s, hole, { tick: 0, by: "a", seq: 0, kind: "join" });
    const b = at(s, "a");
    Object.assign(b, { x, y, vx, vy, z: 1, vz: 6, mode: "roll", rest: { x: 11, y: 31 } });
    return { s, b };
  };

  test("a ball in the air flies over mines and boxes", () => {
    const { s, b } = flying(hole.boxes[0].x, hole.boxes[0].y + 3, 0, -9);
    s.mines.push({ x: b.x, y: b.y - 1.5, live: true, fixed: true, back: -1 });
    for (let i = 0; i < 90; i++) stepWorld(s, WH);
    expect(b.z).toBeGreaterThan(0);
    expect(s.boxes[0]).toBe(false);
    expect(s.mines.at(-1)?.live).toBe(true);
    expect(b.bag).toEqual([]);
  });

  test("a mine still goes off, and a box still opens, for a ball on the ground", () => {
    const s = newWorld(hole);
    applyCmd(s, hole, { tick: 0, by: "a", seq: 0, kind: "join" });
    const b = at(s, "a");
    s.mines.push({ x: b.x, y: b.y - 3, live: true, fixed: true, back: -1 });
    advance(s, WH, TPS, [{ tick: 1, by: "a", seq: 1, kind: "shot", a: -Math.PI / 2, p: 0.3 }]);
    expect(evs(s, "mine", "a")).toHaveLength(1);
  });

  test("blown off the board, it sails out with no invisible wall, comes down and goes back to its last shot", () => {
    const { s, b } = flying(14, 20, 20, 0);
    let last = b.x,
      turnedBack = false;
    for (let i = 0; i < TPS && b.mode === "roll"; i++) {
      stepWorld(s, WH);
      if (b.x < last) turnedBack = true;
      last = b.x;
    }
    expect(turnedBack).toBe(false);
    expect(b.x).toBeGreaterThan(hole.w);
    expect(b.mode).toBe("out");
    expect(evs(s, "splash", "a")).toHaveLength(1);
    advance(s, WH, s.tick + TPS * 2, []);
    expect([b.x, b.y, b.mode]).toEqual([11, 31, "aim"]);
  });
});

describe("knocked off the course", () => {
  const hole = courseOf("plains-1")!;
  const WH = worldOf(hole);
  const sat = { x: 11, y: 31 };
  function thrown(knockFree: boolean) {
    const s = newWorld(hole);
    applyCmd(s, hole, { tick: 0, by: "a", seq: 0, kind: "join" });
    const b = at(s, "a");
    Object.assign(b, { x: 11, y: 20, vx: 20, vy: 0, z: 1, vz: 6, mode: "roll", rest: sat, safe: sat, knocked: true, knockFree });
    advance(s, WH, TPS * 4, []);
    return b;
  }

  test("you drop on the last safe ground you were over, not back where you sat", () => {
    const b = thrown(true);
    expect(b.mode).toBe("aim");
    expect(Math.abs(b.y - 20)).toBeLessThan(1);
    expect(b.x).toBeGreaterThan(11.5);
    expect(standable(WH, b)).toBe(true);
    expect(HAZARDS).not.toContain(groundAt(WH, b));
    expect(b.strokes).toBe(0);
  });

  test("it costs a stroke only where knocks aren't free", () => {
    expect(thrown(false).strokes).toBe(1);
  });

  test("a blast on a ball already rolling from its own shot counts as a knock too", () => {
    const s = newWorld(hole);
    applyCmd(s, hole, { tick: 0, by: "a", seq: 0, kind: "join" });
    const b = at(s, "a");
    Object.assign(b, { x: 11, y: 20, vx: 0, vy: -3, mode: "roll", rest: sat, safe: sat, strokes: 1, knockFree: true });
    blast(b, 10, 20, 24);
    advance(s, WH, TPS * 4, []);
    expect(b.mode).toBe("aim");
    expect(b.x).toBeGreaterThan(11.5);
    expect(Math.abs(b.y - 20)).toBeLessThan(1.5);
    expect(b.strokes).toBe(1);
  });

  test("a ball knocked by another ball remembers where it was last safe", () => {
    const s = newWorld(SANDBOX);
    applyCmd(s, SANDBOX, { tick: 0, by: "a", seq: 0, kind: "join" });
    applyCmd(s, SANDBOX, { tick: 0, by: "b", seq: 0, kind: "join" });
    const b = at(s, "b");
    const from = { x: b.x, y: b.y };
    advance(s, W, TPS * 6, [{ tick: 10, by: "a", seq: 1, kind: "shot", a: angleTo(s, "a", b.x, b.y), p: 0.8 }]);
    expect(b.knocked).toBe(true);
    expect(hyp(b.x - from.x, b.y - from.y)).toBeGreaterThan(2);
    expect(hyp(b.x - b.safe.x, b.y - b.safe.y)).toBeLessThan(1.5);
  });

  test("snapshots from before balls kept a safe spot still load", () => {
    const s = newWorld(SANDBOX);
    applyCmd(s, SANDBOX, { tick: 0, by: "a", seq: 0, kind: "join" });
    const old = JSON.parse(JSON.stringify(pack(s))) as Packed;
    delete (old.balls[0] as { safe?: unknown }).safe;
    const b = unpack(old).balls[0];
    expect(b.safe).toEqual(b.rest);
  });
});

describe("time keeps moving in a still world", () => {
  test("a moving obstacle keeps going while every ball sits still", () => {
    for (const key of ["cold-7", "cold-9"]) {
      const c = courseOf(key)!;
      const s = newWorld(c);
      applyCmd(s, c, { tick: 0, by: "a", seq: 0, kind: "join" });
      const ball = at(s, "a");
      const m = c.movers[0];
      const poses: string[] = [];
      for (let k = 1; k <= 4; k++) {
        advance(s, worldOf(c), k * 37, []);
        expect(ball.mode).toBe("aim");
        expect(ball.t).toBeCloseTo((k * 37) / TPS, 9);
        poses.push(JSON.stringify(poseOf(m, ball.t)));
      }
      expect(new Set(poses).size).toBe(4);
    }
  });

  test("a stun wears off with nobody moving, so you can putt again", () => {
    const s = crowd(["a"]);
    const a = at(s, "a");
    advance(s, W, 10, []);
    a.stunUntil = a.t + 1;
    expect(canShoot(a)).toBe(false);
    advance(s, W, 10 + TPS * 2, []);
    expect(canShoot(a)).toBe(true);
  });

  test("the clock lands where stepping would have left it, to the last bit", () => {
    const c = courseOf("cold-7")!;
    const jumped = newWorld(c);
    applyCmd(jumped, c, { tick: 0, by: "a", seq: 0, kind: "join" });
    advance(jumped, worldOf(c), 500, []);
    const stepped = newWorld(c);
    applyCmd(stepped, c, { tick: 0, by: "a", seq: 0, kind: "join" });
    for (let k = 0; k < 500; k++) stepWorld(stepped, worldOf(c));
    expect(at(jumped, "a").t).toBe(at(stepped, "a").t);
  });
});

describe("items through a run", () => {
  const hole = courseOf("plains-1")!;
  const WH = worldOf(hole);
  const sinkFrom = (s: WorldState, by: string, tick: number) => {
    const b = at(s, by);
    Object.assign(b, { x: hole.cup.x, y: hole.cup.y + 1.5, rest: { x: hole.cup.x, y: hole.cup.y + 1.5 } });
    return { tick, by, seq: 9, kind: "shot", a: -Math.PI / 2, p: 0.1 } as Cmd;
  };

  test("you start a hole with what you carried in", () => {
    const s = newWorld(hole);
    applyCmd(s, hole, { tick: 0, by: "a", seq: 0, kind: "join", bag: ["laser", "coffee"] });
    expect(at(s, "a").bag).toEqual(["laser", "coffee"]);
    expect(carryOf(at(s, "a"))).toBeNull();
  });

  test("what you hold when it goes in is what goes on, armed items included", () => {
    const s = newWorld(hole);
    applyCmd(s, hole, { tick: 0, by: "a", seq: 0, kind: "join", bag: ["laser"] });
    Object.assign(at(s, "a"), { bag: ["laser", "coffee"], armed: "ghost" });
    const cmd = sinkFrom(s, "a", 1);
    advance(s, WH, TPS / 2, [cmd]);
    expect(at(s, "a").mode).toBe("sunk");
    expect(carryOf(at(s, "a"))).toEqual(expect.arrayContaining(["laser", "coffee"]));
    advance(s, WH, TPS * 5, [cmd]);
    expect(at(s, "a").mode).toBe("aim");
    expect(at(s, "a").bag).toEqual(["laser"]);
    expect(carryOf(at(s, "a"))).toEqual(expect.arrayContaining(["laser", "coffee"]));
  });

  test("starting the hole again goes back to what you came in with", () => {
    const s = newWorld(hole);
    applyCmd(s, hole, { tick: 0, by: "a", seq: 0, kind: "join", bag: ["laser"] });
    Object.assign(at(s, "a"), { bag: ["laser", "coffee", "ghost"] });
    applyCmd(s, hole, { tick: 0, by: "a", seq: 1, kind: "reset" });
    expect(at(s, "a").bag).toEqual(["laser"]);
    expect(carryOf(at(s, "a"))).toBeNull();
  });
});

describe("a phone's own unconfirmed commands", () => {
  const shot = (tick: number, seq: number): Pending => ({ tick, by: "me", seq, kind: "shot", a: 0, p: 0.5 });
  const server: Cmd[] = [{ tick: 5, by: "them", seq: 1, kind: "shot", a: 0, p: 0.5 }];

  test("play alongside the server's, in order", () => {
    const { cmds, pending } = withPending(server, [shot(9, 7)], 0);
    expect(cmds.map((c) => c.tick)).toEqual([5, 9]);
    expect(pending).toHaveLength(1);
  });

  test("give way to the server's copy, at the tick the server gave it", () => {
    const { cmds, pending } = withPending([...server, { ...shot(14, 7) }], [shot(9, 7)], 0);
    expect(cmds.map((c) => c.tick)).toEqual([5, 14]);
    expect(pending).toEqual([]);
  });

  test("survive the server's list not having them yet, even with a newer snapshot", () => {
    const { cmds, pending } = withPending([], [shot(9, 7)], 20);
    expect(cmds.map((c) => c.tick)).toEqual([20]);
    expect(pending).toHaveLength(1);
  });

  test("go once confirmed and inside the snapshot", () => {
    const { cmds, pending } = withPending([], [{ ...shot(9, 7), acked: true }], 20);
    expect(cmds).toEqual([]);
    expect(pending).toEqual([]);
  });
});

describe("playing a hole", () => {
  const hole = courseOf("plains-1")!;
  const WH = worldOf(hole);
  const join = (s: WorldState, by: string) => applyCmd(s, hole, { tick: s.tick, by, seq: 0, kind: "join" });

  test("leaving takes your ball away, and the next player gets its color", () => {
    const s = newWorld(hole);
    join(s, "a");
    join(s, "b");
    expect(s.balls.map((b) => b.color)).toEqual([0, 1]);
    applyCmd(s, hole, { tick: 0, by: "a", seq: 1, kind: "leave" });
    expect(s.balls.map((b) => b.id)).toEqual(["b"]);
    join(s, "c");
    expect(at(s, "c").color).toBe(0);
    applyCmd(s, hole, { tick: 0, by: "a", seq: 2, kind: "leave" });
    join(s, "b");
    expect(s.balls).toHaveLength(2);
  });

  test("a few players start on separate tees", () => {
    const s = newWorld(hole);
    for (const id of ["a", "b", "c", "d"]) join(s, id);
    for (let i = 0; i < 4; i++)
      for (let j = i + 1; j < 4; j++) expect(hyp(s.balls[i].x - s.balls[j].x, s.balls[i].y - s.balls[j].y)).toBeGreaterThan(1.4);
  });

  test("a sink reports its strokes, then it's a fresh start on the tee", () => {
    const s = newWorld(hole);
    join(s, "a");
    const b = at(s, "a");
    Object.assign(b, { x: hole.cup.x, y: hole.cup.y + 1.5, rest: { x: hole.cup.x, y: hole.cup.y + 1.5 }, strokes: 2, bag: ["coffee"] });
    advance(s, WH, TPS * 5, [{ tick: 1, by: "a", seq: 1, kind: "shot", a: -Math.PI / 2, p: 0.1 }]);
    const sink = s.events.find((e) => e.ev.type === "sink");
    expect(sink?.strokes).toBe(3);
    expect(at(s, "a").strokes).toBe(0);
    expect(at(s, "a").bag).toEqual([]);
    expect(at(s, "a").mode).toBe("aim");
  });

  test("starting again wipes the strokes on a hole, but not in the open world", () => {
    const s = newWorld(hole);
    join(s, "a");
    Object.assign(at(s, "a"), { strokes: 4, bag: ["coffee"] });
    applyCmd(s, hole, { tick: 0, by: "a", seq: 1, kind: "reset" });
    expect(at(s, "a").strokes).toBe(0);
    expect(at(s, "a").bag).toEqual([]);
    const o = crowd(["a"]);
    Object.assign(at(o, "a"), { strokes: 4 });
    applyCmd(o, SANDBOX, { tick: 0, by: "a", seq: 1, kind: "reset" });
    expect(at(o, "a").strokes).toBe(4);
  });

  test("a ball just outside a moving obstacle's sweep doesn't keep the world from going quiet", () => {
    const spin = SANDBOX.movers.find((m) => m.kind === "spinner")!;
    if (spin.kind !== "spinner") throw new Error();
    const s = crowd(["a"]);
    Object.assign(at(s, "a"), { x: spin.at.x + spin.L + spin.w / 2 + 0.6, y: spin.at.y });
    expect(quiet(s, SANDBOX)).toBe(true);
    Object.assign(at(s, "a"), { x: spin.at.x + 2 });
    expect(quiet(s, SANDBOX)).toBe(false);
  });

  const settles = (seed: number, n: number, a: number, p: number) => {
    const c = buildHole({ course: 0, terrain: 2, style: 0, hazards: 1, seed }, n, "k");
    const s = newWorld(c);
    applyCmd(s, c, { tick: 0, by: "a", seq: 0, kind: "join" });
    advance(s, compile(c), TPS * 12, [{ tick: 0, by: "a", seq: 1, kind: "shot", a, p }]);
    return { c, s };
  };

  test("a ball that stops just past the tip of a sweeper's swing lets the world sleep", () => {
    const { c, s } = settles(3, 4, Math.PI / 2, 0.96);
    expect(c.movers.map((m) => m.kind)).toEqual(["sweeper"]);
    expect(at(s, "a").mode).toBe("aim");
    expect(quiet(s, c)).toBe(true);
  }, 120_000);

  test("a ball that stops just short of a windmill's mouth lets the world sleep", () => {
    const { c, s } = settles(2, 1, (15 * Math.PI) / 16, 0.89);
    expect(c.movers.map((m) => m.kind)).toEqual(["windmill"]);
    expect(at(s, "a").mode).toBe("aim");
    expect(quiet(s, c)).toBe(true);
  }, 120_000);

  test("a ball resting by a marathon door plays the same stepped as fast-forwarded", () => {
    const c = buildHole({ course: 0, chain: 1, terrain: 0, style: 0, hazards: 1, seed: 3 }, 1, "k");
    expect(c.movers.map((m) => m.kind)).toEqual(["door"]);
    const w = compile(c);
    const s = newWorld(c);
    applyCmd(s, c, { tick: 0, by: "a", seq: 0, kind: "join" });
    advance(s, w, TPS * 12, [{ tick: 0, by: "a", seq: 1, kind: "shot", a: -1.780235837, p: 0.676 }]);
    expect(quiet(s, c)).toBe(true);
    const fast = unpack(pack(s)),
      slow = unpack(pack(s));
    advance(fast, w, TPS * 32, []);
    while (slow.tick < TPS * 32) stepWorld(slow, w);
    expect([at(fast, "a").x, at(fast, "a").y]).toEqual([at(slow, "a").x, at(slow, "a").y]);
  }, 120_000);

  test("a Ghost shot that stops in the crate's run goes back like any bad Ghost stop, and the next shot plays from there", () => {
    const s = crowd(["a"]);
    Object.assign(at(s, "a"), { x: 37, y: 39, rest: { x: 37, y: 39 }, bag: ["phase"] });
    advance(s, W, TPS * 14, [
      { tick: 470, by: "a", seq: 1, kind: "use", i: 0 },
      { tick: 480, by: "a", seq: 2, kind: "shot", a: 0, p: 0.28 },
    ]);
    const b = at(s, "a");
    expect([b.mode, b.x, b.y]).toEqual(["aim", 37, 39]);
    expect(landable(W, b)).toBe(true);
    expect(quiet(s, SANDBOX)).toBe(true);
    const from = s.tick;
    advance(s, W, from + TPS * 10, [{ tick: from, by: "a", seq: 3, kind: "shot", a: Math.PI, p: 0.3 }]);
    expect(b.mode).toBe("aim");
    expect(hyp(b.x - 37, b.y - 39)).toBeGreaterThan(3);
    expect(landable(W, b)).toBe(true);
    expect(s.events.filter((e) => e.tick >= from && e.ev.type === "splash")).toEqual([]);
  });

  test("a ball dropped inside the crate is put out on dry ground clear of the bridge rails, and can play on", () => {
    const crate = SANDBOX.movers.find((m) => m.kind === "slider")!;
    if (crate.kind !== "slider") throw new Error();
    const s = crowd(["a"]);
    const b = at(s, "a");
    Object.assign(b, { x: crate.a.x + 0.2, y: crate.a.y - 0.9, rest: { x: crate.a.x + 0.2, y: crate.a.y - 0.9 } });
    advance(s, W, TPS * 10, []);
    expect(b.mode).toBe("aim");
    expect(landable(W, b)).toBe(true);
    expect(quiet(s, SANDBOX)).toBe(true);
    const from = s.tick;
    const spot = { x: b.x, y: b.y };
    advance(s, W, from + TPS * 10, [{ tick: from, by: "a", seq: 1, kind: "shot", a: Math.PI, p: 0.3 }]);
    expect(hyp(b.x - spot.x, b.y - spot.y)).toBeGreaterThan(1);
    expect(s.events.filter((e) => e.tick >= from && e.ev.type === "splash")).toEqual([]);
  });
});

test("a second of ticks is a second of world time, stepping or quiet", () => {
  const s = crowd(["a"]);
  advance(s, W, TPS, [{ tick: 0, by: "a", seq: 1, kind: "shot", a: 0, p: 0.5 }]);
  expect(quiet(s, SANDBOX)).toBe(false);
  expect(s.tick).toBe(TPS);
  expect(at(s, "a").t).toBeCloseTo(1, 9);
  advance(s, W, TPS * 60, []);
  expect(quiet(s, SANDBOX)).toBe(true);
  expect(at(s, "a").t).toBeCloseTo(60, 9);
});

const PINNED = 3583485931;
