import { compile, v, type Course, type Vec } from "../engine";
import { datan2, dcos, hyp } from "../dmath";
import { advance, applyCmd, KIT, newWorld } from "../world";
import type { Leg } from "../wild";

const MOST_SKIPPED = { none: 0.5, jump: 0.7 };

const ME = "me";
const REACH = 60;
const NEAR_LINE = 6;
const TURN = 0.09;
const AROUND = [0, 0.05, -0.05];
const HARD = [0.5, 0.65, 0.8, 1];
const SLOWED = 12;
const SLOWS_BY = 8;
const HOPS = { none: [0], jump: [50, 120] };

type Hopeless = (x: number, y: number, speed: number) => boolean;
type Stretch = { from: Vec; dx: number; dy: number };

function offBy(p: Vec, { from, dx, dy }: Stretch) {
  const u = Math.max(0, Math.min(1, ((p.x - from.x) * dx + (p.y - from.y) * dy) / (dx * dx + dy * dy || 1)));
  return { u, d: hyp(p.x - from.x - u * dx, p.y - from.y - u * dy) };
}

function lands(
  c: Course,
  w: ReturnType<typeof compile>,
  from: Vec,
  a: number,
  p: number,
  hop: number,
  hopeless: Hopeless,
): Vec | "in" | null {
  const here = { ...c, tee: from, tees: [], checkpoints: [] };
  const s = newWorld(here, { rules: { ...KIT } });
  const act = (seq: number, x: { kind: "join" | "shot" | "use"; bag?: ["jump"]; a?: number; p?: number; i?: number }) =>
    applyCmd(s, here, { tick: s.tick, by: ME, seq, ...x }, w);
  act(0, { kind: "join", ...(hop ? { bag: ["jump"] } : {}) });
  act(1, { kind: "shot", a, p });
  if (hop) {
    advance(s, w, hop, []);
    act(2, { kind: "use", i: 0 });
  }
  for (let k = 0; k < 60; k++) {
    advance(s, w, s.tick + 48, []);
    const b = s.balls[0];
    if (!b || b.mode === "sunk") return "in";
    if (b.mode === "out" || b.strokes !== 1) return null;
    if (b.mode === "aim") return v(b.x, b.y);
    if (b.mode === "roll" && b.z === 0 && hopeless(b.x, b.y, hyp(b.vx, b.vy))) return null;
  }
  return null;
}

function worstLeak(c: Course, legs: Leg[], item: keyof typeof MOST_SKIPPED, w = compile(c), enough = MOST_SKIPPED[item]): number {
  const upTo = [0];
  for (const g of legs) upTo.push(upTo[upTo.length - 1] + hyp(g.to.x - g.from.x, g.to.y - g.from.y));
  const all = upTo[legs.length];
  const line: Stretch[] = legs.map((g) => ({ from: g.from, dx: g.to.x - g.from.x, dy: g.to.y - g.from.y }));
  const along = (p: Vec) => {
    let gap = NEAR_LINE,
      at = 0;
    line.forEach((g, j) => {
      const { u, d } = offBy(p, g);
      if (d >= gap) return;
      gap = d;
      at = upTo[j] + u * (upTo[j + 1] - upTo[j]);
    });
    return at;
  };
  let worst = 0;
  legs.forEach((g, i) => {
    if (g.kind !== "roll" || legs[i - 1]?.kind === "ride") return;
    const goal = upTo[i] + MOST_SKIPPED[item] * all;
    const beyond = line.flatMap(({ from, dx, dy }, j) => {
      if (upTo[j + 1] <= goal) return [];
      const u = Math.max(0, (goal - upTo[j]) / (upTo[j + 1] - upTo[j]));
      return [{ from: v(from.x + dx * u, from.y + dy * u), dx: dx * (1 - u), dy: dy * (1 - u) }];
    });
    const hopeless: Hopeless = (x, y, speed) =>
      speed < SLOWED && beyond.every((b) => offBy(v(x, y), b).d > NEAR_LINE + (speed * speed) / SLOWS_BY);
    const tried: number[] = [];
    for (let j = i + 1; j < legs.length; j++)
      for (const u of [0, 0.25, 0.5, 0.75, 1]) {
        const q = v(legs[j].from.x + (legs[j].to.x - legs[j].from.x) * u, legs[j].from.y + (legs[j].to.y - legs[j].from.y) * u);
        const far = hyp(q.x - g.from.x, q.y - g.from.y);
        if (far > REACH || (upTo[j] + (upTo[j + 1] - upTo[j]) * u - upTo[i]) / all <= Math.max(worst, MOST_SKIPPED[item])) continue;
        const straight = datan2(q.y - g.from.y, q.x - g.from.x);
        if (tried.some((a) => dcos(a - straight) > 1 - (TURN * TURN) / 2)) continue;
        tried.push(straight);
        for (const d of AROUND)
          for (const p of HARD)
            for (const hop of HOPS[item]) {
              if (worst > enough) return;
              const end = lands(c, w, g.from, straight + d, p, hop, hopeless);
              if (end) worst = Math.max(worst, ((end === "in" ? all : along(end)) - upTo[i]) / all);
            }
      }
  });
  return worst;
}

export const leaks = (c: Course, legs: Leg[], w = compile(c)) =>
  (["none", "jump"] as const).some((item) => worstLeak(c, legs, item, w) > MOST_SKIPPED[item]);
