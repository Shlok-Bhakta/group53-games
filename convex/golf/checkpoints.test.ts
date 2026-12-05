import { describe, expect, test } from "vitest";
import { CHECK_R, compile, CUP_SAFE_R, inPoly, OUT_S, standable, v, type Course, type Power, type Vec } from "./engine";
import { hyp } from "./dmath";
import { advance, applyCmd, newWorld, RAM, TPS, type Ball, type Cmd, type Rules, type WorldState } from "./world";
import { checkpointsFor, CHECKPOINTS } from "./checkpoints";
import { distanceField } from "./distance";
import { buildHole } from "./build";
import { courseOf, worldOf } from "./holes";
import type { Settings } from "../modes";

const box = (x0: number, y0: number, x1: number, y1: number) => [v(x0, y0), v(x1, y0), v(x1, y1), v(x0, y1)];
const LONG: Course = {
  id: "long",
  name: "Long",
  course: "Test",
  theme: "hills",
  par: 4,
  w: 70,
  h: 24,
  tee: v(4, 12),
  tees: [v(4, 8), v(4, 16)],
  cup: v(64, 12),
  off: "oob",
  greens: [{ poly: box(1, 1, 68, 23) }],
  zones: [{ kind: "water", poly: box(30, 1, 33, 23) }],
  walls: [],
  blocks: [],
  props: [],
  bumpers: [],
  movers: [],
  portals: [],
  wells: [],
  lamps: [],
  boxes: [],
  mines: [],
  checkpoints: [v(20, 12), v(45, 12)],
};
const WL = compile(LONG);
const RULES: Rules = { cap: 99, turns: false, knockFree: true, markR: 0, respawn: true };

function game(ids: string[], rules: Rules = RULES): WorldState {
  const s = newWorld(LONG, { rules });
  ids.forEach((id, i) => applyCmd(s, LONG, { tick: 0, by: id, seq: i, kind: "join" }));
  return s;
}
const ball = (s: WorldState, id: string) => s.balls.find((b) => b.id === id)!;
const put = (b: Ball, at: Vec) => Object.assign(b, { x: at.x, y: at.y, rest: { ...at }, safe: { ...at } });
const far = (a: Vec, b: Vec) => hyp(a.x - b.x, a.y - b.y);
const run = (s: WorldState, seconds: number, cmds: Cmd[] = []) => advance(s, WL, s.tick + Math.round(TPS * seconds), cmds);
const popped = (s: WorldState, id: string) => s.events.some((e) => e.id === id && e.ev.type === "pop");
const give = (b: Ball, item: Power) => b.bag.push(item);

describe("checkpoints", () => {
  test("in a game every ball's home is the tee it starts on", () => {
    const s = game(["a", "b"]);
    for (const b of s.balls) {
      expect(b.home).toEqual({ x: b.x, y: b.y });
      expect(b.cp).toBe(-1);
    }
  });

  test("your own shot into the water costs a stroke and puts you back at the tee, not where you hit from", () => {
    const s = game(["a"]);
    const a = ball(s, "a");
    put(a, v(26, 12));
    run(s, 0.1, [{ tick: s.tick, by: "a", seq: 1, kind: "shot", a: 0, p: 0.5 }]);
    run(s, 4);
    expect(a.mode).toBe("aim");
    expect(a.strokes).toBe(2);
    expect(far(a, LONG.tee)).toBeLessThan(0.01);
  });

  test("rolling near a checkpoint lights it, and from then on that's where you come back", () => {
    const s = game(["a"]);
    const a = ball(s, "a");
    put(a, v(16, 12));
    run(s, 0.1, [{ tick: s.tick, by: "a", seq: 1, kind: "shot", a: 0, p: 0.3 }]);
    run(s, 3);
    expect(a.cp).toBe(0);
    expect(a.home).toEqual(LONG.checkpoints![0]);
    expect(s.events.some((e) => e.id === "a" && e.ev.type === "checkpoint")).toBe(true);
    put(a, v(27, 12));
    run(s, 0.1, [{ tick: s.tick, by: "a", seq: 2, kind: "shot", a: 0, p: 0.5 }]);
    run(s, 4);
    expect(far(a, LONG.checkpoints![0])).toBeLessThan(0.01);
  });

  test("passing a few units wide of a checkpoint still lights it", () => {
    const s = game(["a"]);
    const a = ball(s, "a");
    put(a, v(12, 12 + CHECK_R - 1));
    run(s, 0.1, [{ tick: s.tick, by: "a", seq: 1, kind: "shot", a: 0, p: 0.35 }]);
    run(s, 3);
    expect(a.x).toBeGreaterThan(22);
    expect(a.cp).toBe(0);
  });

  test("an older checkpoint never lights again, so getting knocked back never moves you further back", () => {
    const s = game(["a"]);
    const a = ball(s, "a");
    put(a, v(45 - CHECK_R * 2, 12));
    run(s, 0.1, [{ tick: s.tick, by: "a", seq: 1, kind: "shot", a: 0, p: 0.4 }]);
    run(s, 3);
    expect(a.cp).toBe(1);
    put(a, v(20 - CHECK_R * 2, 12));
    run(s, 0.1, [{ tick: s.tick, by: "a", seq: 2, kind: "shot", a: 0, p: 0.4 }]);
    run(s, 3);
    expect(a.x).toBeGreaterThan(20 - CHECK_R);
    expect(a.cp).toBe(1);
    expect(a.home).toEqual(LONG.checkpoints![1]);
  });

  test("outside a game nothing changes: no home, and water still puts you back where you hit from", () => {
    const s = newWorld(LONG);
    applyCmd(s, LONG, { tick: 0, by: "a", seq: 0, kind: "join" });
    const a = ball(s, "a");
    expect(a.home).toBeUndefined();
    put(a, v(26, 12));
    run(s, 0.1, [{ tick: s.tick, by: "a", seq: 1, kind: "shot", a: 0, p: 0.5 }]);
    run(s, 4);
    expect(far(a, v(26, 12))).toBeLessThan(0.01);
  });
});

describe("blowing people up", () => {
  test("an Orbital Laser right on someone blows them up: back to their checkpoint, no stroke", () => {
    const s = game(["a", "b"]);
    const b = ball(s, "b");
    put(b, v(50, 12));
    b.cp = 0;
    b.home = { ...LONG.checkpoints![0] };
    give(ball(s, "a"), "laser");
    run(s, 0.05, [{ tick: s.tick, by: "a", seq: 1, kind: "fire", i: 0, x: 50.5, y: 12 }]);
    run(s, 1 + OUT_S + 0.2);
    expect(popped(s, "b")).toBe(true);
    expect(b.mode).toBe("aim");
    expect(far(b, LONG.checkpoints![0])).toBeLessThan(0.01);
    expect(b.strokes).toBe(0);
  });

  test("a Rail Gun blows up everyone on its line", () => {
    const s = game(["a", "b", "c"]);
    put(ball(s, "a"), v(10, 12));
    put(ball(s, "b"), v(40, 12));
    put(ball(s, "c"), v(55, 12));
    give(ball(s, "a"), "railgun");
    run(s, 0.05, [{ tick: s.tick, by: "a", seq: 1, kind: "fire", i: 0, x: 40, y: 12 }]);
    run(s, OUT_S + 0.3);
    expect(popped(s, "b") && popped(s, "c")).toBe(true);
    expect(popped(s, "a")).toBe(false);
  });

  test("a laid Landmine blows up the next ball over it", () => {
    const s = game(["a", "b"]);
    const b = ball(s, "b");
    put(b, v(40, 12));
    give(ball(s, "a"), "mine");
    run(s, 0.05, [{ tick: s.tick, by: "a", seq: 1, kind: "fire", i: 0, x: 44, y: 12 }]);
    run(s, 0.05, [{ tick: s.tick, by: "b", seq: 1, kind: "shot", a: 0, p: 0.3 }]);
    run(s, 2);
    expect(popped(s, "b")).toBe(true);
  });

  test("nothing blows you up inside the ring round the cup", () => {
    const s = game(["a", "b"]);
    const b = ball(s, "b");
    const near = v(LONG.cup.x - CUP_SAFE_R + 0.8, LONG.cup.y);
    put(b, near);
    give(ball(s, "a"), "laser");
    give(ball(s, "a"), "railgun");
    run(s, 0.05, [{ tick: s.tick, by: "a", seq: 1, kind: "fire", i: 0, x: near.x, y: near.y }]);
    run(s, 1.5, [{ tick: s.tick + 2, by: "a", seq: 2, kind: "fire", i: 0, x: near.x, y: near.y }]);
    expect(popped(s, "b")).toBe(false);
    expect(far(b, near)).toBeLessThan(0.01);
  });

  test("a ram from inside the ring can't blow up a ball sitting just inside it", () => {
    const s = game(["a", "b"]);
    const a = ball(s, "a"),
      b = ball(s, "b");
    Object.assign(b, { x: LONG.cup.x - CUP_SAFE_R + 0.1, y: LONG.cup.y, vx: 0, vy: 0 });
    Object.assign(a, { x: b.x + 0.7, y: b.y, vx: -30, vy: 0, mode: "roll" });
    run(s, 2 / TPS);
    expect(popped(s, "b")).toBe(false);
  });

  test("ram someone at full speed and their ball blows up while yours keeps most of its speed", () => {
    const s = game(["a", "b"]);
    const a = ball(s, "a"),
      b = ball(s, "b");
    const home = { ...b.home! };
    put(a, v(36, 12));
    put(b, v(41, 12));
    run(s, 0.02, [{ tick: s.tick, by: "a", seq: 1, kind: "shot", a: 0, p: 1 }]);
    let before = 0;
    while (!popped(s, "b") && s.tick < TPS * 3) {
      before = hyp(a.vx, a.vy);
      run(s, 1 / TPS);
    }
    expect(popped(s, "b")).toBe(true);
    expect(before).toBeGreaterThan(RAM.speed);
    expect(hyp(a.vx, a.vy)).toBeGreaterThan(before * RAM.keep * 0.95);
    expect(a.vx).toBeGreaterThan(0);
    run(s, OUT_S + 0.3);
    expect(far(b, home)).toBeLessThan(0.01);
  });

  test("the faster ball does the blowing up, even hitting at an angle", () => {
    const s = game(["a", "b"]);
    const a = ball(s, "a"),
      b = ball(s, "b");
    Object.assign(a, { x: 40, y: 12, vx: 12, vy: 38, mode: "roll" });
    Object.assign(b, { x: 40.7, y: 12.15, vx: -18, vy: 0, mode: "roll" });
    run(s, 2 / TPS);
    expect(popped(s, "b")).toBe(true);
    expect(popped(s, "a")).toBe(false);
  });

  test("a gentle tap only knocks, like before", () => {
    const s = game(["a", "b"]);
    put(ball(s, "a"), v(36, 12));
    put(ball(s, "b"), v(39, 12));
    run(s, 0.02, [{ tick: s.tick, by: "a", seq: 1, kind: "shot", a: 0, p: 0.3 }]);
    run(s, 4);
    expect(popped(s, "b")).toBe(false);
    expect(ball(s, "b").x).toBeGreaterThan(39.5);
  });

  test("two balls blown back to the same tee never land on top of each other", () => {
    const s = game(["a", "b", "c"]);
    put(ball(s, "a"), v(10, 20));
    put(ball(s, "b"), v(50, 11));
    put(ball(s, "c"), v(50, 13.2));
    ball(s, "b").home = { ...LONG.tee };
    ball(s, "c").home = { ...LONG.tee };
    give(ball(s, "a"), "laser");
    run(s, 0.05, [{ tick: s.tick, by: "a", seq: 1, kind: "fire", i: 0, x: 50, y: 12 }]);
    run(s, 1 + OUT_S + 0.3);
    const [b, c] = [ball(s, "b"), ball(s, "c")];
    expect(popped(s, "b") && popped(s, "c")).toBe(true);
    for (const o of s.balls) for (const p of s.balls) if (o !== p) expect(far(o, p)).toBeGreaterThan(o.r + p.r);
    expect(far(b, LONG.tee)).toBeLessThan(3.5);
    expect(far(c, LONG.tee)).toBeLessThan(3.5);
  });
});

describe("the first shot off the tee", () => {
  test("rolls straight through the balls packed round it", () => {
    const s = game(["a", "b", "c"]);
    const a = ball(s, "a");
    const b = ball(s, "b");
    put(b, v(a.x + 3, a.y));
    const was = { x: b.x, y: b.y };
    run(s, 0.02, [{ tick: s.tick, by: "a", seq: 1, kind: "shot", a: 0, p: 0.4 }]);
    run(s, 4);
    expect(far(b, was)).toBe(0);
    expect(a.x).toBeGreaterThan(was.x + 1);
    expect(a.through).toBe(false);
  });

  test("a shot from anywhere else hits them as usual", () => {
    const s = game(["a", "b"]);
    put(ball(s, "a"), v(10, 12));
    put(ball(s, "b"), v(13, 12));
    run(s, 0.02, [{ tick: s.tick, by: "a", seq: 1, kind: "shot", a: 0, p: 0.4 }]);
    run(s, 4);
    expect(ball(s, "b").x).toBeGreaterThan(13.5);
  });
});

describe("where checkpoints go", () => {
  const level = (c: Course, p: Vec) =>
    !c.zones.some((z) => ["slope", "mound", "boost", "ramp", "conveyor", "wind"].includes(z.kind) && inPoly(p, z.poly));

  test("small holes get none", () => {
    for (const key of ["plains-1", "plains-2", "cold-1"]) {
      const c = courseOf(key)!;
      expect(checkpointsFor(c, worldOf(c))).toEqual([]);
    }
  });

  test("a long hole gets them on flat, safe ground, each nearer the cup than the last", () => {
    const c = courseOf("plains-7")!;
    const w = worldOf(c);
    const cps = checkpointsFor(c, w);
    expect(cps.length).toBeGreaterThan(0);
    const field = distanceField(c, w);
    let last = field(c.tee.x, c.tee.y);
    for (const p of cps) {
      expect(standable(w, p)).toBe(true);
      expect(level(c, p)).toBe(true);
      expect(far(p, c.cup)).toBeGreaterThan(CUP_SAFE_R);
      expect(field(p.x, p.y)).toBeLessThan(last - CHECKPOINTS.every / 2);
      last = field(p.x, p.y);
    }
  });

  test("a game's generated fairway holes are built with checkpoints, its mini holes without", () => {
    const s = { course: 0, holes: 3, seed: 7, terrain: 0, hazards: 1 } as Settings;
    const fair = buildHole({ ...s, style: 1 }, 0, "fair");
    expect(fair.checkpoints?.length).toBeGreaterThan(0);
    expect(worldOf(fair).course.checkpoints).toEqual(fair.checkpoints);
    expect(buildHole({ ...s, style: 0 }, 0, "mini").checkpoints).toEqual([]);
  }, 60_000);
});
