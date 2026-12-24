import { describe, expect, test } from "vitest";
import { compile, rng, standable, v, type Course, type Vec } from "../engine";
import { SANDBOX } from "../sandbox";
import { advance, applyCmd, fingerprint, newWorld, quiet, stepWorld, TPS, type Rules } from "../world";
import { WILD_BIOMES } from "./biomes";
import { draft } from "./compose";

const RULES: Rules = { cap: 99, turns: false, knockFree: true, markR: 3.2, respawn: true, v: 2, kit: 1 };
const crowd = (c: Course, spots: Vec[]) => {
  const s = newWorld(c, { collide: false, rules: RULES });
  spots.forEach((p, i) => {
    applyCmd(s, c, { tick: 0, by: `p${i}`, seq: 0, kind: "join" });
    Object.assign(s.balls[i], { x: p.x, y: p.y, rest: p });
  });
  return s;
};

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
function edgeOfReach(lone: Course, m: Mover): Vec[] {
  const s = crowd(lone, [lone.tee]);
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

const bare = (c: Course, m: Mover): Course => ({
  ...c,
  movers: [m],
  wild: { platforms: [], traffic: [], tides: [], cannons: [], planets: [] },
});
const SWEEPER: Mover = { kind: "sweeper", at: v(20, 10), L: 5.5, w: 0.5, dir: v(1, 0), arc: 1, period: 2.2 };

describe("a still ball", () => {
  test("keeps the world awake only where a moving obstacle can reach it", () => {
    const courses = [draft(3, "hills", "trail", 1)!.course, draft(3, "server", "trail", 1)!.course, SANDBOX, bare(SANDBOX, SWEEPER)];
    expect(courses.flatMap((c) => c.movers.map((m) => m.kind))).toEqual(
      expect.arrayContaining(["spinner", "sweeper", "windmill", "slider", "door"]),
    );
    for (const c of courses)
      for (const m of c.movers) {
        const lone = bare(c, m),
          left = edgeOfReach(lone, m);
        expect(left.length, `${c.name} ${m.kind}`).toBeGreaterThan(20);
        const s = crowd(lone, left),
          w = compile(lone);
        const touched = new Set<string>();
        for (let k = 0; k < cycleOf(m) * 1.2 * TPS; k++) {
          stepWorld(s, w);
          s.balls.forEach((ball, i) => {
            if (ball.mode !== "aim" || ball.x !== left[i].x || ball.y !== left[i].y) touched.add(ball.id);
          });
        }
        expect(
          left.filter((_, i) => !touched.has(`p${i}`)),
          `${c.name} ${m.kind}`,
        ).toEqual([]);
      }
  }, 120_000);

  test.each(WILD_BIOMES.map((b) => b.key))(
    "sleeps in %s exactly as if every tick had been stepped",
    (biome) => {
      const c = draft(3, biome, "trail", 1)!.course,
        w = compile(c),
        r = rng(9);
      for (let round = 0; round < 6; round++) {
        const spots: Vec[] = [];
        while (spots.length < 3) {
          const p = v(r() * c.w, r() * c.h);
          if (standable(w, p)) spots.push(p);
        }
        const jump = crowd(c, spots),
          step = crowd(c, spots);
        advance(jump, w, TPS * 25, []);
        while (step.tick < TPS * 25) stepWorld(step, w);
        expect(fingerprint(jump), `round ${round}`).toBe(fingerprint(step));
      }
    },
    60_000,
  );

  test.each(WILD_BIOMES.map((b) => b.key))(
    "rides in %s exactly as if every tick had been stepped",
    (biome) => {
      const c = draft(2, biome, "mega", 1)!.course,
        w = compile(c);
      c.wild!.platforms.forEach((p, i) => {
        const riders = () => {
          const s = crowd(c, [c.tee]);
          Object.assign(s.balls[0], { ride: { i, x: p.kind === "disc" ? p.r / 2 : 0, y: 0 } });
          return s;
        };
        const jump = riders(),
          step = riders();
        advance(jump, w, TPS * 40, []);
        while (step.tick < TPS * 40) stepWorld(step, w);
        expect(fingerprint(jump), `${p.kind} ${i}`).toBe(fingerprint(step));
      });
    },
    120_000,
  );
  test("on a ride lets the world sleep once its whole way is clear", () => {
    const c = draft(2, "hills", "mega", 1)!.course,
      w = compile(c),
      s = crowd(c, [c.tee]);
    const i = c.wild!.platforms.findIndex((p) => p.kind !== "disc");
    Object.assign(s.balls[0], { ride: { i, x: 0, y: 0 } });
    advance(s, w, TPS * 60, []);
    expect(quiet(s, c)).toBe(true);
  });
});
