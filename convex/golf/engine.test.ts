import { describe, expect, test } from "vitest";
import {
  BALL_R,
  CUP_R,
  DECEL,
  DOOR,
  RESTING,
  reachSlack,
  SLIDER_R,
  WINDMILL_R,
  DT,
  MAX_SPEED,
  activate,
  compile,
  groundAt,
  inPoly,
  rng,
  newSim,
  poseOf,
  shoot,
  step,
  v,
  type Course,
  type Ground,
  type Sim,
  type World,
} from "./engine";
import { BUMPER_PLAINS } from "./plains";
import { COLD_START } from "./coldstart";
import { SANDBOX } from "./sandbox";
import { advance, applyCmd, newWorld, pack, quiet, stepWorld, TPS, unpack } from "./world";

const settle = (sim: Sim, world: World, seconds = 40) => {
  for (let i = 0; i < seconds / DT && (sim.mode === "roll" || sim.mode === "out"); i++) step(sim, world);
  return sim;
};
const ROLL_DRAG = 0.12;
const rollDistance = (power: number) => {
  const v0 = MAX_SPEED * power;
  return v0 / ROLL_DRAG - (DECEL.green / (ROLL_DRAG * ROLL_DRAG)) * Math.log(1 + (ROLL_DRAG * v0) / DECEL.green);
};
const powerFor = (distance: number) => {
  let lo = 0,
    hi = 1;
  for (let i = 0; i < 30; i++) {
    const m = (lo + hi) / 2;
    if (rollDistance(m) < distance) lo = m;
    else hi = m;
  }
  return hi;
};
const MAX_ROLL = rollDistance(1);
const box = (x0: number, y0: number, x1: number, y1: number) => [v(x0, y0), v(x1, y0), v(x1, y1), v(x0, y1)];

function plain(extra: Partial<Course> = {}): Course {
  return {
    id: "test",
    name: "Test",
    course: "Test",
    theme: "hills",
    par: 3,
    w: 30,
    h: 70,
    tee: v(15, 60),
    cup: v(15, 10),
    off: "oob",
    greens: [{ poly: box(5, 5, 25, 65) }],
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
    ...extra,
  };
}

describe("golf physics", () => {
  test("a full-power putt rolls about as far as the drag model says", () => {
    const c = plain({ greens: [{ poly: box(5, 5, 25, 200) }], h: 210, tee: v(15, 190) });
    const sim = newSim(c);
    shoot(sim, -Math.PI / 2, 1);
    settle(sim, compile(c));
    expect(190 - sim.y).toBeGreaterThan(MAX_ROLL * 0.9);
    expect(190 - sim.y).toBeLessThan(MAX_ROLL * 1.1);
  });

  test("a gentle putt drops; a hard one lips out and keeps going", () => {
    const c = plain();
    const world = compile(c);
    const soft = newSim(c);
    Object.assign(soft, { x: 15, y: 13 });
    shoot(soft, -Math.PI / 2, powerFor(3.4));
    settle(soft, world);
    expect(soft.mode).toBe("sunk");

    const hard = newSim(c);
    Object.assign(hard, { x: 15 + CUP_R * 0.6, y: 12 });
    shoot(hard, -Math.PI / 2, 0.95);
    for (let i = 0; i < 0.3 / DT; i++) step(hard, world);
    expect(hard.mode).toBe("roll");
  });

  test("water costs a stroke and puts the ball back where it was hit from", () => {
    const c = plain({ zones: [{ kind: "water", poly: box(5, 30, 25, 34) }] });
    const sim = newSim(c);
    shoot(sim, -Math.PI / 2, 0.8);
    settle(sim, compile(c));
    expect(sim.strokes).toBe(2);
    expect(sim.mode).toBe("aim");
    expect(sim.y).toBeCloseTo(60);
  });

  test("a ramp throws the ball over a stream; landing outside the walls is out of bounds", () => {
    const c = plain({
      zones: [
        { kind: "water", poly: box(5, 38, 25, 42) },
        { kind: "ramp", poly: box(13.7, 48, 16.3, 51), dir: v(0, -1), lift: 0.62 },
      ],
    });
    const world = compile(c);
    const sim = newSim(c);
    let flew = 0;
    shoot(sim, -Math.PI / 2, 0.9);
    for (let i = 0; i < 30 / DT && sim.mode === "roll"; i++) {
      step(sim, world);
      flew = Math.max(flew, sim.z);
    }
    expect(flew).toBeGreaterThan(0.7);
    expect(sim.strokes).toBe(1);
    expect(sim.y).toBeLessThan(38);
    expect(groundAt(world, v(2, 30))).toBe<Ground>("oob");
  });

  test("islands are holes in the green", () => {
    const c = plain({ greens: [{ poly: box(5, 5, 25, 65) }, { poly: box(12, 30, 18, 36) }] });
    const world = compile(c);
    expect(groundAt(world, v(15, 33))).toBe("oob");
    expect(groundAt(world, v(8, 33))).toBe("green");
  });

  test("the same shot at the same moment plays out exactly the same", () => {
    const c = BUMPER_PLAINS[1];
    const world = compile(c);
    const run = () => {
      const sim = newSim(c);
      for (let i = 0; i < 1.3 / DT; i++) step(sim, world);
      shoot(sim, -1.4, 0.7);
      settle(sim, world);
      return [sim.x, sim.y, sim.strokes, sim.mode];
    };
    expect(run()).toEqual(run());
  });

  test("a mulligan takes the last shot back", () => {
    const c = plain();
    const sim = newSim(c);
    sim.bag = ["mulligan"];
    shoot(sim, -1.2, 0.5);
    settle(sim, compile(c));
    activate(sim, 0);
    expect(sim.strokes).toBe(0);
    expect(sim.x).toBeCloseTo(15);
    expect(sim.bag).toEqual([]);
  });

  test("ice barely slows the ball; sand stops it fast", () => {
    const roll = (kind: "green" | "ice" | "sand") => {
      const flat = plain({ greens: [], zones: [{ kind, poly: box(0, 0, 999, 999) }], w: 999, h: 999 });
      const sim = newSim(flat);
      Object.assign(sim, { x: 10, y: 500 });
      shoot(sim, 0, 0.3);
      settle(sim, compile(flat), 60);
      return sim.x - 10;
    };
    expect(roll("ice")).toBeGreaterThan(roll("green") * 3);
    expect(roll("sand")).toBeLessThan(roll("green") / 2);
  });

  test("windmill blades open and close", () => {
    const mill = {
      kind: "windmill" as const,
      hub: v(0, 0),
      L: 3,
      arms: 4,
      omega: 1.3,
      mouth: [v(-1, 0), v(1, 0)] as [typeof v extends (...a: never[]) => infer R ? R : never, ReturnType<typeof v>],
      height: 2.7,
    };
    const states = new Set<boolean>();
    for (let t = 0; t < 6; t += 0.05) {
      const pose = poseOf(mill, t);
      if (pose.kind === "windmill") states.add(pose.closed);
    }
    expect(states).toEqual(new Set([true, false]));
  });
});

describe("the shape of the ground", () => {
  const uphill = plain({ zones: [{ kind: "slope", poly: box(5, 36, 25, 42), dir: v(0, 1), strength: 12 }] });
  const fly = (c: Course, power: number, angle = -Math.PI / 2) => {
    const world = compile(c);
    const sim = newSim(c);
    shoot(sim, angle, power);
    let top = 0,
      launches = 0;
    for (let i = 0; i < 20 / DT && sim.mode === "roll"; i++) {
      step(sim, world);
      top = Math.max(top, sim.z);
      launches += sim.events.filter((e) => e.type === "launch").length;
      sim.events.length = 0;
    }
    return { sim, top, launches };
  };

  test("hit hard up a slope, the ball leaves the ground at the top and comes down past it", () => {
    const { sim, top, launches } = fly(uphill, 0.9);
    expect(top).toBeGreaterThan(0.5);
    expect(launches).toBe(1);
    expect(sim.y).toBeLessThan(36);
    expect(sim.z).toBe(0);
  });

  test("a ball that can't make it up rolls back down to the bottom", () => {
    const { sim, top } = fly(uphill, 0.42);
    expect(top).toBe(0);
    expect(sim.mode).toBe("aim");
    expect(sim.y).toBeGreaterThan(42);
  });

  test("a slope too steep to stop on that runs into a wall holds the ball against it, at rest within seconds", () => {
    const steep = plain({ zones: [{ kind: "slope", poly: box(5, 40, 25, 65), dir: v(0, 1), strength: 7 }] });
    for (const [x, angle] of [
      [15, Math.PI / 2],
      [15, Math.PI / 2 + 0.6],
      [8, Math.PI / 2 - 0.4],
    ]) {
      const { sim } = fly({ ...steep, tee: v(x, 45) }, 0.15, angle);
      expect(sim.mode, `from x ${x} at ${angle}`).toBe("aim");
      expect(sim.rollT, `from x ${x} at ${angle}`).toBeLessThan(8);
      expect(sim.y).toBeGreaterThan(64);
    }
  });

  test("a slope that ends in a sharp V holds the ball in it between both walls, at rest within seconds", () => {
    const vee = plain({
      greens: [{ poly: [v(5, 5), v(25, 5), v(25, 40), v(15, 65), v(5, 40)] }],
      zones: [{ kind: "slope", poly: box(5, 30, 25, 65), dir: v(0, 1), strength: 7 }],
    });
    for (const x of [15, 11, 19.5]) {
      const { sim } = fly({ ...vee, tee: v(x, 35) }, 0.05, Math.PI / 2);
      expect(sim.mode, `from x ${x}`).toBe("aim");
      expect(sim.rollT, `from x ${x}`).toBeLessThan(10);
      expect(sim.y).toBeGreaterThan(60);
    }
  });

  test("a slope that runs along a wall at an angle still slides the ball down beside it", () => {
    const s = Math.SQRT1_2;
    const slanted = plain({ zones: [{ kind: "slope", poly: box(5, 5, 25, 65), dir: v(s, s), strength: 9 }] });
    const { sim } = fly({ ...slanted, tee: v(24.4, 20) }, 0.02, 0);
    expect(sim.y).toBeGreaterThan(60);
  });

  test("going fast off the top of a drop, it sails out over the slope", () => {
    const drop = plain({ zones: [{ kind: "slope", poly: box(5, 30, 25, 42), dir: v(0, -1), strength: 9 }] });
    const { top, launches } = fly(drop, 0.8);
    expect(top).toBeGreaterThan(0.3);
    expect(launches).toBe(1);
  });

  test("flat ground, and a wall bounce on a slope, never throw it in the air", () => {
    expect(fly(plain(), 1).top).toBe(0);
    const tilted = plain({ zones: [{ kind: "slope", poly: box(5, 5, 25, 65), dir: v(0, 1), strength: 3 }] });
    expect(fly(tilted, 1).top).toBe(0);
    expect(fly(tilted, 0.6, Math.PI / 2).top).toBe(0);
  });

  test("rolling into a cross slope through its side is no drop, so no hop", () => {
    const cross = plain({ zones: [{ kind: "slope", poly: box(5, 30, 25, 42), dir: v(1, 0), strength: 7 }] });
    for (const lean of [-0.5, 0.5]) expect(fly(cross, 0.7, -Math.PI / 2 + lean).top).toBe(0);
    const inset = plain({ zones: [{ kind: "slope", poly: box(8, 30, 22, 42), dir: v(1, 0), strength: 7 }] });
    for (const x of [7.3, 7.6, 20.6, 20.9]) expect(fly({ ...inset, tee: v(x, 60) }, 0.7, -Math.PI / 2 + 0.05).top, `from x ${x}`).toBe(0);
  });

  test("a ball loaded from before balls kept their tilt starts from the ground it's on", () => {
    const world = compile(uphill);
    const sim = newSim(uphill);
    Object.assign(sim, { y: 38, vy: 6, mode: "roll", rollT: 1 });
    delete sim.tilt;
    let top = 0;
    for (let i = 0; i < 2 / DT && sim.mode === "roll"; i++) {
      step(sim, world);
      top = Math.max(top, sim.z);
    }
    expect(top).toBe(0);
    expect(sim.tilt).toBeDefined();
  });

  test("a rise that ends at the water's edge throws a fast ball over it; a slow one still splashes", () => {
    const lip = plain({
      zones: [
        { kind: "slope", poly: box(5, 36, 25, 42), dir: v(0, 1), strength: 12 },
        { kind: "water", poly: box(5, 31, 25, 36) },
      ],
    });
    const fast = fly(lip, 1);
    expect(fast.top).toBeGreaterThan(0.5);
    expect(fast.sim.mode).not.toBe("out");
    expect(fast.sim.y).toBeLessThan(31);
    expect(fast.sim.strokes).toBe(1);
    const world = compile(lip);
    const splashes = [0.46, 0.5, 0.54, 0.58, 0.62].some((power) => {
      const slow = newSim(lip);
      Object.assign(slow, { y: 43, rest: v(15, 43) });
      shoot(slow, -Math.PI / 2, power);
      for (let i = 0; i < 6 / DT && slow.mode === "roll"; i++) step(slow, world);
      return slow.mode === "out";
    });
    expect(splashes).toBe(true);
  });

  test("a long bowl is a valley: a ball rolling down it is drawn to its middle line", () => {
    const valley = plain({
      zones: [{ kind: "mound", poly: box(8, 20, 22, 55), center: v(15, 55), to: v(15, 20), radius: 7, strength: -6 }],
      tee: v(19, 58),
    });
    const { sim } = fly(valley, 0.5);
    expect(Math.abs(sim.x - 15)).toBeLessThan(1.5);
  });

  test("a hill's crest sends a fast ball airborne and lets a slow one roll over", () => {
    const hill = plain({
      zones: [{ kind: "mound", poly: box(11, 31, 19, 39), center: v(15, 35), radius: 4, strength: 9 }],
      tee: v(15.02, 60),
    });
    expect(fly(hill, 1).top).toBeGreaterThan(0.02);
    expect(fly(hill, 0.5).top).toBeLessThan(0.02);
  });
});

describe("the ground under a ball", () => {
  const plainly = (c: Course, p: { x: number; y: number }): Ground => {
    for (let i = c.zones.length - 1; i >= 0; i--) {
      const z = c.zones[i];
      if (z.kind in DECEL && inPoly(p, z.poly)) return z.kind as Ground;
    }
    let inside = false;
    for (const g of c.greens) if (inPoly(p, g.poly)) inside = !inside;
    return inside ? (c.surface ?? "green") : c.off;
  };

  const islands = plain({
    greens: [{ poly: box(5, 5, 25, 65) }, { poly: box(12, 30, 18, 36) }],
    zones: [
      { kind: "water", poly: box(5, 40, 25, 44.5) },
      { kind: "bridge", poly: box(13.2, 39, 16.8, 45.5) },
      { kind: "sand", poly: [v(7, 12), v(11.3, 10.1), v(12.6, 15.4), v(8.2, 17.7)] },
    ],
  });

  test.each([islands, SANDBOX, ...BUMPER_PLAINS, ...COLD_START].map((c) => [c.id, c] as const))(
    "the per-cell cache answers exactly what checking every zone and board would, the second time too: %s",
    (_, c) => {
      const world = compile(c);
      const r = rng(c.w * 31 + c.h);
      const spots = Array.from({ length: 3000 }, () => ({ x: -2 + r() * (c.w + 4), y: -2 + r() * (c.h + 4) }));
      for (let pass = 0; pass < 2; pass++)
        for (const p of spots) expect(groundAt(world, p), `${c.id} at ${p.x},${p.y}`).toBe(plainly(c, p));
    },
  );
});

describe("wind over the whole hole", () => {
  const drift = (c: Course, armed: Sim["armed"] = null) => {
    const world = compile(c);
    const sim = newSim(c);
    sim.armed = armed;
    shoot(sim, -Math.PI / 2, 0.6);
    settle(sim, world);
    return sim.x - c.tee.x;
  };
  const windy = plain({ wind: { dir: v(1, 0), strength: 6 } });

  test("a rolling ball is nudged downwind, and one in the air is carried much further", () => {
    const rolled = drift(windy),
      flown = drift(windy, "spring");
    expect(rolled).toBeGreaterThan(0.3);
    expect(rolled).toBeLessThan(4);
    expect(flown).toBeGreaterThan(rolled * 1.5);
    expect(drift(plain())).toBe(0);
    expect(drift(plain({ wind: { dir: v(-1, 0), strength: 6 } }))).toBeLessThan(-0.3);
  });

  test("even a gale lets a ball come to rest, on ice too", () => {
    const rink = plain({ wind: { dir: v(1, 0), strength: 6 }, zones: [{ kind: "ice", poly: box(5, 5, 25, 65) }] });
    const sim = newSim(rink);
    shoot(sim, -Math.PI / 2, 0.2);
    expect(settle(sim, compile(rink)).mode).toBe("aim");
  });
});

describe("timing obstacles", () => {
  const tube = (movers: Course["movers"]) => plain({ greens: [{ poly: box(5, 20, 15, 40) }], tee: v(10, 38), cup: v(10, 22), movers });
  const sweeper = { kind: "sweeper" as const, at: v(6.6, 30), dir: v(1, 0), L: 6, arc: 1.2, period: 3, phase: 0, w: 0.4 };
  const door = { kind: "door" as const, a: v(5, 30), b: v(15, 30), period: 3.6, shut: 0.45 };
  const stillAt = (c: Course, p: { x: number; y: number }) => Object.assign(newSim(c), { x: p.x, y: p.y, rest: v(p.x, p.y) });

  test("a sweeper swings back and forth across the tube, never past its arc", () => {
    const angles: number[] = [];
    for (let t = 0; t < 6; t += 0.01) {
      const pose = poseOf(sweeper, t);
      if (pose.kind !== "sweeper") throw new Error(pose.kind);
      angles.push(pose.angle);
      const ahead = poseOf(sweeper, t + 1e-6);
      if (ahead.kind === "sweeper") expect(pose.omega).toBeCloseTo((ahead.angle - pose.angle) / 1e-6, 3);
    }
    expect(Math.max(...angles)).toBeCloseTo(sweeper.arc, 3);
    expect(Math.min(...angles)).toBeCloseTo(-sweeper.arc, 3);
  });

  test("a sweeper shoves a ball in its swing and leaves one behind its hinge alone", () => {
    const c = tube([sweeper]);
    const w = compile(c);
    const inTheWay = stillAt(c, v(10, 30));
    const behind = stillAt(c, v(7, 37));
    let moved = false;
    for (let i = 0; i < 3 / DT; i++) {
      step(inTheWay, w);
      step(behind, w);
      if (inTheWay.mode === "roll") moved = true;
    }
    expect(moved).toBe(true);
    expect(behind.mode).toBe("aim");
    expect([behind.x, behind.y]).toEqual([7, 37]);
  });

  test("a world goes quiet with a ball outside a sweeper's swing, and not with one in it", () => {
    const c = tube([sweeper]);
    const s = newWorld(c);
    applyCmd(s, c, { tick: 0, by: "a", seq: 0, kind: "join" });
    Object.assign(s.balls[0], { x: 7, y: 37 });
    expect(quiet(s, c)).toBe(true);
    Object.assign(s.balls[0], { x: 10, y: 30, rest: v(10, 30) });
    expect(quiet(s, c)).toBe(false);
    advance(s, compile(c), TPS * sweeper.period * 3, []);
    expect(quiet(s, c)).toBe(true);
  });

  test("a ball left in a doorway is pushed clear as it shuts, and then the world can sleep", () => {
    const c = tube([door]);
    const s = newWorld(c);
    applyCmd(s, c, { tick: 0, by: "a", seq: 0, kind: "join" });
    Object.assign(s.balls[0], { x: 10, y: 30.1, rest: v(10, 30.1) });
    expect(quiet(s, c)).toBe(false);
    advance(s, compile(c), TPS * door.period * 2, []);
    expect(Math.abs(s.balls[0].y - 30)).toBeGreaterThan(0.6);
    expect(quiet(s, c)).toBe(true);
  });

  const longSweep = { kind: "sweeper" as const, at: v(6.6, 30), dir: v(1, 0), L: 5.5, arc: 1.249, period: 2.6, phase: 0.5 / 624, w: 0.4 };
  const edgeCases: [string, Course["movers"][number], (off: number) => { x: number; y: number }][] = [
    ["door", door, (off) => v(10, 30 + DOOR.r + BALL_R + off)],
    [
      "windmill",
      { kind: "windmill", hub: v(10, 30), L: 3, arms: 4, omega: 1.2, mouth: [v(8, 30), v(12, 30)], height: 2.7 },
      (off) => v(10, 30 + WINDMILL_R + BALL_R + off),
    ],
    ["sweeper", sweeper, (off) => v(sweeper.at.x + sweeper.L + sweeper.w / 2 + BALL_R + off, 30)],
    ["spinner", { kind: "spinner", at: v(10, 30), L: 3, arms: 2, omega: 1.4, w: 0.4 }, (off) => v(10 + 3 + 0.2 + BALL_R + off, 30)],
    [
      "crate",
      { kind: "slider", a: v(7, 30), b: v(13, 30), size: v(1.4, 1.6), period: 3 },
      (off) => v(10, 30 + 0.8 + SLIDER_R + BALL_R + off),
    ],
    ["long fast sweeper", longSweep, (off) => v(longSweep.at.x + longSweep.L + longSweep.w / 2 + BALL_R + off, 30)],
  ];
  for (const [name, mover, at] of edgeCases)
    test(`a ${name} hits a ball just inside where it wakes the world, and leaves one at or past that line asleep, stepped or fast-forwarded`, () => {
      const c = tube([mover]);
      const w = compile(c);
      const slack = reachSlack(mover);
      for (const [off, hit] of [
        [-slack - 0.002, true],
        [-slack + 0.002, false],
        [-RESTING, false],
        [0, false],
        [0.01, false],
      ] as const) {
        const s = newWorld(c);
        applyCmd(s, c, { tick: 0, by: "a", seq: 0, kind: "join" });
        const p = at(off);
        Object.assign(s.balls[0], { x: p.x, y: p.y, rest: p });
        expect(quiet(s, c), `${name} ${off}`).toBe(!hit);
        const fast = unpack(pack(s)),
          slow = unpack(pack(s));
        advance(fast, w, TPS * 8, []);
        while (slow.tick < TPS * 8) stepWorld(slow, w);
        expect(quiet(fast, c), `${name} ${off}`).toBe(true);
        expect([fast.balls[0].x, fast.balls[0].y], `${name} ${off}`).toEqual([slow.balls[0].x, slow.balls[0].y]);
        expect(fast.balls[0].x !== p.x || fast.balls[0].y !== p.y, `${name} ${off}`).toBe(hit);
      }
    });

  test("a ball the long sweeper's tick-by-tick poses never touch leaves the world asleep for good", () => {
    const c = tube([longSweep]);
    const s = newWorld(c);
    applyCmd(s, c, { tick: 0, by: "a", seq: 0, kind: "join" });
    const p = v(longSweep.at.x + 6.07399, 30);
    Object.assign(s.balls[0], { x: p.x, y: p.y, rest: p });
    expect(quiet(s, c)).toBe(true);
    const slow = unpack(pack(s));
    const world = compile(c);
    while (slow.tick < TPS * 180) stepWorld(slow, world);
    expect([slow.balls[0].x, slow.balls[0].y]).toEqual([p.x, p.y]);
    expect(quiet(slow, c)).toBe(true);
  });

  test("a rolling ball meets a crate at its full radius, so a shot on Absolute Zero settles instead of rattling forever", () => {
    const c = COLD_START.find((h) => h.name === "Absolute Zero")!;
    expect(c.movers.some((m) => m.kind === "slider")).toBe(true);
    const s = newWorld(c);
    applyCmd(s, c, { tick: 0, by: "a", seq: 0, kind: "join" });
    advance(s, compile(c), TPS * 30, [{ tick: 0, by: "a", seq: 1, kind: "shot", a: -1.5987963267948966, p: 0.32 }]);
    expect(s.balls[0].mode).toBe("aim");
  });

  test("a ball put out of a crate lands where it ends up, not short of it: a side that would leave it in the water is skipped", () => {
    const crate = { kind: "slider" as const, a: v(10, 10), b: v(9, 10), size: v(1, 1), period: 3 };
    const c = plain({
      greens: [{ poly: box(5, 5, 15, 15) }],
      tee: v(7, 13),
      cup: v(7, 7),
      movers: [crate],
      zones: [{ kind: "water", poly: box(10.935, 5, 15, 15) }],
    });
    const w = compile(c);
    const s = newWorld(c);
    applyCmd(s, c, { tick: 0, by: "a", seq: 0, kind: "join" });
    Object.assign(s.balls[0], { x: 10.49, y: 10, rest: v(10.49, 10) });
    advance(s, w, TPS * 10, []);
    const b = s.balls[0];
    expect(b.mode).toBe("aim");
    expect(groundAt(w, b)).not.toBe("water");
    expect(quiet(s, c)).toBe(true);
    const from = s.tick;
    advance(s, w, from + TPS * 10, [{ tick: from, by: "a", seq: 1, kind: "shot", a: Math.PI, p: 0.2 }]);
    expect(s.events.filter((e) => e.ev.type === "splash")).toEqual([]);
  });

  test("a ball put out of a crate by a corner lands on the checked spot, not nudged into the water by the next edge", () => {
    const crate = { kind: "slider" as const, a: v(10, 10), b: v(9, 10), size: v(1, 1), period: 6 };
    const c = plain({
      greens: [{ poly: box(5, 5, 15, 15) }],
      tee: v(7, 13),
      cup: v(7, 7),
      movers: [crate],
      zones: [{ kind: "water", poly: box(10.9, 9.5202, 15, 15) }],
    });
    const w = compile(c);
    const s = newWorld(c);
    applyCmd(s, c, { tick: 0, by: "a", seq: 0, kind: "join" });
    Object.assign(s.balls[0], { x: 10.49, y: 9.52, rest: v(10.49, 9.52) });
    advance(s, w, TPS * 10, []);
    const b = s.balls[0];
    expect(b.mode).toBe("aim");
    expect(groundAt(w, b)).not.toBe("water");
    expect(quiet(s, c)).toBe(true);
    const from = s.tick;
    advance(s, w, from + TPS * 10, [{ tick: from, by: "a", seq: 1, kind: "shot", a: -Math.PI / 2, p: 0.2 }]);
    expect(s.events.filter((e) => e.ev.type === "splash")).toEqual([]);
    expect(b.y).toBeLessThan(8);
  });

  test("a ball left inside a crate's box is put out by its nearest side, not carried, and the world sleeps", () => {
    const crate = { kind: "slider" as const, a: v(7, 30), b: v(13, 30), size: v(1.4, 1.6), period: 3 };
    const c = tube([crate]);
    const s = newWorld(c);
    applyCmd(s, c, { tick: 0, by: "a", seq: 0, kind: "join" });
    Object.assign(s.balls[0], { x: 7, y: 30.5, rest: v(7, 30.5) });
    advance(s, compile(c), TPS * 10, []);
    expect(quiet(s, c)).toBe(true);
    expect(s.balls[0].y).toBeGreaterThan(30 + 0.8 + SLIDER_R + BALL_R - RESTING * 2);
  });

  test("a door slides shut and open on its cycle, and only stops a ball while it's shut", () => {
    const shut: boolean[] = [];
    for (let t = 0; t < door.period; t += 0.05) {
      const pose = poseOf(door, t);
      if (pose.kind !== "door") throw new Error(pose.kind);
      expect(pose.k).toBeGreaterThanOrEqual(0);
      expect(pose.k).toBeLessThanOrEqual(1);
      shut.push(pose.closed);
    }
    const share = shut.filter(Boolean).length / shut.length;
    expect(share).toBeGreaterThan(0.3);
    expect(share).toBeLessThan(0.5);
    const c = tube([door]);
    const w = compile(c);
    const through = (t: number) => {
      const sim = Object.assign(newSim(c), { t });
      shoot(sim, -Math.PI / 2, 0.45);
      settle(sim, w, 8);
      return sim.y;
    };
    expect(through(0.2 * door.period)).toBeGreaterThan(30);
    expect(through(0.6 * door.period)).toBeLessThan(30);
  });
});
