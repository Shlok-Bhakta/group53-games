import type { Course, Vec, World } from "./engine";
import { datan2, hyp } from "./dmath";
import { distanceField, type Field } from "./distance";
import { advance, applyCmd, newWorld, pack, TPS, unpack, type Packed, type Rules, type WorldState } from "./world";

const MAX_ROLL_S = 12;

export type Try = { a: number; p: number; score: number; sunk: boolean };
export type Shot = { from: Packed; a: number; p: number };
const BOT = "bot";
const TRAIL_EVERY = 8;
const ON_THE_GROUND = 0.15;
const STEADY = {
  keep: 5,
  wobble: [
    [0.07, 1.07],
    [-0.07, 0.93],
  ],
};

export function trailOf(w: World, { from, a, p }: Shot): Vec[] {
  const s = unpack(from);
  applyCmd(s, w.course, { tick: s.tick, by: BOT, seq: 1, kind: "shot", a, p });
  const pts: Vec[] = [];
  const end = s.tick + MAX_ROLL_S * TPS;
  while (s.tick < end) {
    advance(s, w, s.tick + TRAIL_EVERY, []);
    const b = s.balls.find((x) => x.id === BOT);
    if (!b || b.mode !== "roll") break;
    if (b.z <= ON_THE_GROUND) pts.push({ x: b.x, y: b.y });
  }
  return pts;
}

export function tryShot(w: World, from: Packed, id: string, a: number, p: number) {
  const s = unpack(from);
  applyCmd(s, w.course, { tick: s.tick, by: id, seq: 1, kind: "shot", a, p });
  let sunk = false;
  const end = s.tick + MAX_ROLL_S * TPS;
  while (s.tick < end) {
    advance(s, w, Math.min(end, s.tick + TPS / 4), []);
    if (s.events.some((e) => e.ev.type === "sink" && e.id === id)) {
      sunk = true;
      break;
    }
    s.events.length = 0;
    const b = s.balls.find((x) => x.id === id);
    if (!b || (b.mode === "aim" && s.balls.every((o) => o.mode === "aim"))) break;
  }
  s.events.length = 0;
  return { s, sunk };
}

export function bestShot(
  w: World,
  from: Packed,
  id: string,
  field: Field = distanceField(w.course, w),
  opts: { angles?: number; powers?: number[]; sinkWithin?: number } = {},
): Try | null {
  const c = w.course;
  const me = from.balls.find((b) => b.id === id);
  if (!me) return null;
  const n = opts.angles ?? 32;
  const powers = opts.powers ?? [0.12, 0.2, 0.3, 0.42, 0.56, 0.72, 0.88, 1];
  const toCup = datan2(c.cup.y - me.y, c.cup.x - me.x);
  const angles = [...Array.from({ length: n }, (_, i) => -Math.PI + (i * 2 * Math.PI) / n), toCup - 0.06, toCup, toCup + 0.06];
  const d = hyp(c.cup.x - me.x, c.cup.y - me.y);
  const near = Math.min(1, Math.sqrt(d / 60) + 0.05);
  const mayHole = opts.sinkWithin === undefined || d <= opts.sinkWithin;
  const rate = (a: number, p: number): Try & { lost: boolean } => {
    const { s, sunk } = tryShot(w, from, id, a, p);
    const b = s.balls.find((x) => x.id === id);
    const penalty = b ? Math.max(0, b.strokes - me.strokes - 1) * 6 : 0;
    return { a, p, score: sunk ? -1 : b ? field(b.x, b.y) + penalty : 1e9, sunk, lost: !sunk && (!b || penalty > 0) };
  };
  const wobbles = (t: Try) => STEADY.wobble.map(([da, kp]) => rate(t.a + da, Math.min(1, t.p * kp)));
  const tried: Try[] = [];
  const holes = (a: number, p: number) => {
    const t = rate(a, p);
    if (t.sunk && !mayHole) return null;
    tried.push(t);
    return t.sunk && wobbles(t).every((x) => !x.lost) ? t : null;
  };
  for (const p of [near * 0.9, near, near * 1.12]) {
    const t = holes(toCup, Math.min(1, p));
    if (t) return t;
  }
  for (const a of angles)
    for (const p of powers) {
      const t = holes(a, p);
      if (t) return t;
    }
  let pick: Try | null = null,
    safest = Infinity;
  for (const t of tried.sort((x, y) => x.score - y.score).slice(0, STEADY.keep)) {
    const worst = Math.max(t.score, ...wobbles(t).map((x) => x.score));
    if (worst < safest) {
      safest = worst;
      pick = t;
    }
  }
  return pick;
}

export const TIMING = { waits: [1.1], start: 6 };

const later = (w: World, from: Packed, seconds: number) => {
  const s = unpack(from);
  advance(s, w, s.tick + Math.round(seconds * TPS), []);
  return pack(s);
};

export function playHole(
  c: Course,
  w: World,
  opts: {
    limit?: number;
    shaky?: (k: number) => number;
    angles?: number;
    powers?: number[];
    onShot?: (shot: Shot) => void;
    timing?: { start: number; waits: number[] };
  } = {},
) {
  const limit = opts.limit ?? 8;
  const field = distanceField(c, w);
  const rules: Rules = { cap: 99, turns: false, knockFree: false, markR: 0 };
  let s: WorldState = newWorld(c, { rules });
  applyCmd(s, c, { tick: 0, by: BOT, seq: 0, kind: "join" });
  const timed = opts.timing && c.movers.length ? opts.timing : null;
  if (timed?.start) s = unpack(later(w, pack(s), timed.start));
  for (let stroke = 1; stroke <= limit; stroke++) {
    const now = pack(s);
    let from = now;
    let shot = bestShot(w, from, BOT, field, opts);
    for (const wait of timed?.waits ?? []) {
      if (shot?.sunk) break;
      const then = later(w, now, wait);
      const t = bestShot(w, then, BOT, field, opts);
      if (t && (!shot || t.score < shot.score)) {
        shot = t;
        from = then;
      }
    }
    if (!shot) return null;
    const a = shot.a + (opts.shaky ? opts.shaky(0) * 0.08 : 0),
      p = Math.min(1, Math.max(0.05, shot.p * (1 + (opts.shaky ? opts.shaky(1) * 0.08 : 0))));
    opts.onShot?.({ from, a, p });
    const r = tryShot(w, from, BOT, a, p);
    if (r.sunk) return stroke;
    s = r.s;
    if (!s.balls.length) return null;
  }
  return null;
}
