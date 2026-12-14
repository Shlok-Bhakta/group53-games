import { describe, expect, test, vi } from "vitest";
import { BALL_R, closest, compile, poseOf, v, type Course, type Vec } from "./engine";
import { botLine, generateHole, problems, SWEEP } from "./gen";
import { joinRooms } from "./chain";
import { SANDBOX } from "./sandbox";
import { circle } from "./shapes";
import { withTees } from "./holes";
import { applyCmd, newWorld, quiet, stepWorld, TPS } from "./world";

describe("generated holes", () => {
  const cases = [
    { seed: 101, n: 0, terrain: 0, style: 0, hazards: 1 },
    { seed: 101, n: 4, terrain: 1, style: 0, hazards: 2 },
    { seed: 202, n: 2, terrain: 0, style: 1, hazards: 1 },
    { seed: 202, n: 7, terrain: 1, style: 1, hazards: 0 },
    { seed: 303, n: 5, terrain: 2, style: 2, hazards: 2 },
    { seed: 404, n: 3, terrain: 3, style: 0, hazards: 1 },
    { seed: 406, n: 6, terrain: 3, style: 1, hazards: 1 },
  ];
  for (const o of cases)
    test(`seed ${o.seed}, hole ${o.n + 1}, terrain ${o.terrain}, style ${o.style}`, () => {
      const log: string[] = [];
      const c = generateHole(o, (m) => log.push(m));
      expect(
        log.some((l) => l.startsWith("kept")),
        log.join("\n"),
      ).toBe(true);
      expect(
        problems(
          c,
          c.zones.some((z) => z.kind === "ramp"),
        ),
      ).toBeNull();
      expect(c.par).toBeGreaterThanOrEqual(2);
      expect(c.par).toBeLessThanOrEqual(7);
      if (o.terrain === 1) expect(c.theme).toBe("ice");
      if (o.terrain === 0) expect(c.theme).toBe("hills");
      if (o.terrain === 3) expect(c.theme).toBe("desert");
      if (o.terrain === 3) expect(c.zones.some((z) => z.kind === "water")).toBe(false);
      if (o.style === 1) expect(c.greens.every((g) => g.rim === false)).toBe(true);
      if (o.style === 0) expect(c.greens.every((g) => g.rim !== false)).toBe(true);
      const line = botLine(c).flat();
      const onLine = c.boxes.filter((b) => line.some((p) => p.x === b.x && p.y === b.y));
      expect(onLine.length).toBeGreaterThanOrEqual(1);
      expect(onLine.some((b) => c.boxes.some((o) => o !== b && Math.hypot(o.x - b.x, o.y - b.y) < 2.01))).toBe(true);
    }, 240_000);

  test("a seed's hole doesn't depend on what was generated before it (the caches)", async () => {
    const a = { seed: 101, n: 0, terrain: 0, style: 0, hazards: 1 },
      b = { seed: 101, n: 0, terrain: 1, style: 1, hazards: 2 };
    generateHole(a);
    const after = generateHole(b);
    vi.resetModules();
    const fresh = (await import("./gen")).generateHole(b);
    expect(after).toEqual(fresh);
  }, 120_000);
});

const box = (x0: number, y0: number, x1: number, y1: number) => [v(x0, y0), v(x1, y0), v(x1, y1), v(x0, y1)];
let boards = 0;
function board(greens: Vec[][], extra: Partial<Course> = {}): Course {
  return withTees({
    id: `board-${boards++}`,
    name: "Board",
    course: "Test",
    theme: "hills",
    par: 3,
    w: 40,
    h: 40,
    tee: v(10, 35),
    cup: v(10, 6),
    off: "oob",
    greens: greens.map((poly) => ({ poly })),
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
    mines: [],
    ...extra,
  });
}
const TUBE = box(6, 3, 14, 38);
const ELL = [v(6, 3), v(34, 3), v(34, 11), v(14, 11), v(14, 38), v(6, 38)];

describe("slopes the ball can't read", () => {
  test("two slopes stacked on one spot are thrown out, one alone is fine", () => {
    const one = { kind: "slope" as const, poly: box(6, 18, 14, 24), dir: v(1, 0), strength: 6 };
    expect(problems(board([TUBE], { zones: [one] }))).toBeNull();
    const two = { kind: "slope" as const, poly: box(6, 20, 14, 26), dir: v(0, 1), strength: 6 };
    expect(problems(board([TUBE], { zones: [one, two] }))).toBe("slopes stacked on each other");
    const hill = { kind: "mound" as const, poly: circle(10, 21, 3, 20), center: v(10, 21), radius: 3, strength: 6 };
    expect(problems(board([TUBE], { zones: [one, hill] }))).toBe("slopes stacked on each other");
    const apart = { kind: "slope" as const, poly: box(6, 26, 14, 30), dir: v(0, 1), strength: 6 };
    expect(problems(board([TUBE], { zones: [one, apart] }))).toBeNull();
    const sliver = { kind: "slope" as const, poly: box(6, 23.88, 14, 30), dir: v(0, 1), strength: 6 };
    expect(problems(board([TUBE], { zones: [one, sliver] }))).toBe("slopes stacked on each other");
    const after = { kind: "slope" as const, poly: box(6, 24, 14, 30), dir: v(0, 1), strength: 6 };
    expect(problems(board([TUBE], { zones: [one, after] }))).toBeNull();
  });

  test("a slope by the rim on the outside of a bend is thrown out, the same slope down a straight is not", () => {
    const bend = { tee: v(10, 35), cup: v(30, 7) };
    const corner = { kind: "slope" as const, poly: box(6, 3, 12, 9), dir: v(0, 1), strength: 6 };
    expect(problems(board([ELL], { ...bend, zones: [corner] }))).toBe("a slope on the outside of a bend");
    const down = { kind: "slope" as const, poly: box(6, 26, 14, 32), dir: v(0, 1), strength: 6 };
    expect(problems(board([ELL], { ...bend, zones: [down] }))).toBeNull();
    const rimless = [{ poly: ELL, rim: false }];
    expect(problems(board([], { ...bend, greens: rimless, zones: [corner] }))).toBe("a slope on the outside of a bend");
    expect(problems(board([], { ...bend, greens: rimless, zones: [down] }))).toBeNull();
  });
});

const armsOf = (m: Course["movers"][number], t: number) => {
  const pose = poseOf(m, t);
  if (pose.kind === "spinner" && m.kind === "spinner")
    return Array.from({ length: m.arms }, (_, k) => pose.angle + (k * Math.PI * 2) / m.arms);
  return pose.kind === "sweeper" ? [pose.angle] : [];
};

describe("moving obstacles", () => {
  test("a spinner or sweeper that would pin a ball against the wall is thrown out", () => {
    const spin = (L: number) => ({ kind: "spinner" as const, at: v(10, 20), L, arms: 2, omega: 1.4, w: SWEEP.w });
    expect(problems(board([TUBE], { movers: [spin(2.2)] }))).toBeNull();
    expect(problems(board([TUBE], { movers: [spin(3.2)] }))).toBe("spinner hits the wall");
    const sweep = (L: number) => ({ kind: "sweeper" as const, at: v(7.6, 20), dir: v(1, 0), L, arc: 1.1, period: 3, w: SWEEP.w });
    expect(problems(board([TUBE], { movers: [sweep(4.6)] }))).toBeNull();
    expect(problems(board([TUBE], { movers: [sweep(5.8)] }))).toBe("sweeper hits the wall");
    expect(problems(board([TUBE], { movers: [spin(2.2), sweep(4.6)] }))).toBe("movers in each other's way");
  });

  test("a crate that passes close to a wall or a rock partway along its run is thrown out, with or without a rim", () => {
    const crate = { kind: "slider" as const, a: v(8.2, 20), b: v(11.8, 20), size: v(1.4, 1.6), period: 3 };
    const wall = (y: number) => ({ pts: [v(10, y), v(10, 28)], w: 0.6, h: 0.6, style: "wood" as const });
    for (const rim of [true, false]) {
      const greens = [{ poly: TUBE, rim }];
      expect(problems(board([], { greens, movers: [crate], walls: [wall(22.6)] }))).toBeNull();
      expect(problems(board([], { greens, movers: [crate], walls: [wall(21.34)] }))).toBe("a crate pins a ball against the wall");
      const rock = { at: v(10, 22.2), r: 0.5, h: 0.6, solid: true, kind: "rock" as const };
      expect(problems(board([], { greens, movers: [crate], props: [rock] }))).toBe("a crate pins a ball against a bumper");
    }
  });

  const sample = [1, 2, 3, 4, 5, 6].flatMap((seed) => [0, 1].map((n) => ({ seed, n, terrain: 2, style: 0, hazards: 1 })));
  let made: Course[] | undefined;
  const holesOf = () => (made ??= sample.map((o) => generateHole(o)));
  test("about a third of mini holes get a timing obstacle, of more than one kind, none touching a wall", () => {
    const holes = holesOf();
    const timed = holes.filter((c) => c.movers.length);
    expect(timed.length).toBeGreaterThanOrEqual(Math.floor(sample.length / 4));
    expect(new Set(timed.flatMap((c) => c.movers.map((m) => m.kind))).size).toBeGreaterThanOrEqual(2);
    for (const c of timed) {
      const walls = compile(c).segs.filter((s) => s.h < 50);
      for (const m of c.movers) {
        if (m.kind !== "spinner" && m.kind !== "sweeper") continue;
        for (let t = 0; t < 8; t += 0.05)
          for (const a of armsOf(m, t))
            for (let d = 0; d <= m.L; d += 0.25) {
              const p = v(m.at.x + Math.cos(a) * d, m.at.y + Math.sin(a) * d);
              const gap = Math.min(
                ...walls.map((s) => {
                  const q = closest(p, s.a, s.b);
                  return Math.hypot(p.x - q.x, p.y - q.y) - s.r;
                }),
              );
              expect(gap - m.w / 2, `${c.name} ${m.kind}`).toBeGreaterThan(2 * BALL_R);
            }
      }
    }
  }, 600_000);

  test("a still ball keeps the world awake only where a moving obstacle can reach it", () => {
    const [a, b] = holesOf();
    const courses = [...holesOf().filter((c) => c.movers.length), joinRooms(a, b), SANDBOX];
    expect(courses.flatMap((c) => c.movers.map((m) => m.kind))).toEqual(
      expect.arrayContaining(["spinner", "sweeper", "windmill", "slider", "door"]),
    );
    for (const c of courses)
      for (const m of c.movers) {
        const left = edgeOfReach(c, m);
        expect(left.length, `${c.name} ${m.kind}`).toBeGreaterThan(20);
        const s = newWorld(c, { collide: false });
        left.forEach((p, i) => {
          applyCmd(s, c, { tick: 0, by: `p${i}`, seq: 0, kind: "join" });
          Object.assign(s.balls[i], { x: p.x, y: p.y, rest: p });
        });
        const w = compile({ ...c, movers: [m] });
        const touched = new Set<string>();
        for (let k = 0; k < cycleOf(m) * 1.2 * TPS; k++) {
          stepWorld(s, w);
          s.balls.forEach((ball, i) => {
            if (ball.mode !== "aim" || ball.x !== left[i].x || ball.y !== left[i].y) touched.add(ball.id);
          });
        }
        const still = left.filter((_, i) => !touched.has(`p${i}`));
        expect(still, `${c.name} ${m.kind}`).toEqual([]);
      }
  }, 600_000);
});

type Mover = Course["movers"][number];
const cycleOf = (m: Mover) => (m.kind === "spinner" || m.kind === "windmill" ? (Math.PI * 2) / Math.abs(m.omega) : m.period);
const pointsOf = (m: Mover): Vec[] =>
  m.kind === "spinner" || m.kind === "sweeper"
    ? [v(m.at.x - m.L, m.at.y - m.L), v(m.at.x + m.L, m.at.y + m.L)]
    : m.kind === "windmill"
      ? m.mouth
      : m.kind === "door"
        ? [m.a, m.b]
        : [m.a, m.b].flatMap((p) => [v(p.x - m.size.x / 2, p.y - m.size.y / 2), v(p.x + m.size.x / 2, p.y + m.size.y / 2)]);
function edgeOfReach(c: Course, m: Mover): Vec[] {
  const lone = { ...c, movers: [m] };
  const s = newWorld(lone);
  applyCmd(s, lone, { tick: 0, by: "a", seq: 0, kind: "join" });
  const awake = (p: Vec) => {
    Object.assign(s.balls[0], { x: p.x, y: p.y, rest: p });
    return !quiet(s, lone);
  };
  const ps = pointsOf(m),
    step = 0.07;
  const x0 = Math.min(...ps.map((p) => p.x)) - 1,
    x1 = Math.max(...ps.map((p) => p.x)) + 1,
    y0 = Math.min(...ps.map((p) => p.y)) - 1,
    y1 = Math.max(...ps.map((p) => p.y)) + 1;
  const out: Vec[] = [];
  for (let x = x0; x <= x1; x += step)
    for (let y = y0; y <= y1; y += step) {
      const p = v(x, y);
      if (awake(p) && [v(x + step, y), v(x - step, y), v(x, y + step), v(x, y - step)].some((q) => !awake(q))) out.push(p);
    }
  return out;
}
