import { compile, inPoly, rng, type Course, type Vec, type World } from "../engine";
import { dcos, dexp, dlog, DTWO_PI } from "../dmath";
import { advance, applyCmd, TPS } from "../world";
import { standAt } from "./certify";

export type Station = { at: Vec; a: number; p: number; tick: number };
export type Craze = {
  score: number;
  surprise: number;
  bits: number;
  variety: number;
  timing: number;
  shape: number;
  choice: number;
  out: number;
  spots: { at: Vec; end: Vec; out: boolean }[];
};
const HANDS = { angle: 0.055, power: 0.06, throws: 12, cell: 3, wait: 9 };
const LN2 = dlog(2);
export const entropy = (counts: Iterable<number>) => {
  const n = [...counts].filter((x) => x > 0);
  const all = n.reduce((a, x) => a + x, 0);
  return n.reduce((h, x) => h - (x / all) * (dlog(x / all) / LN2), 0);
};
const bell = (r: () => number) => Math.sqrt(-2 * dlog(1 - r() * 0.999999)) * dcos(DTWO_PI * r());

function throwBall(c: Course, w: World, at: Vec, a: number, p: number, tick: number) {
  const s = standAt(c, at, tick);
  applyCmd(s, c, { tick, by: "me", seq: 1, kind: "shot", a, p: Math.max(0.03, Math.min(1, p)) }, w);
  let last = at;
  for (let k = 0; k < 14 * 6; k++) {
    advance(s, w, s.tick + TPS / 6, []);
    const b = s.balls[0];
    if (s.events.some((e) => e.ev.type === "sink") || !b || b.mode === "sunk") return { end: last, how: "sunk" };
    if (b.mode === "out" || b.strokes > 1) return { end: last, how: "out" };
    last = { x: b.x, y: b.y };
    if (b.mode === "aim") break;
  }
  return { end: last, how: "rest" };
}

export function features(c: Course) {
  const n = new Map<string, number>();
  const add = (k: string, by = 1) => n.set(k, (n.get(k) ?? 0) + by);
  c.movers.forEach((m) => add(m.kind));
  c.bumpers.forEach(() => add("bumper"));
  c.mines?.forEach(() => add("mine"));
  c.portals.forEach(() => add("portal"));
  c.props.forEach((p) => p.solid && add("tree"));
  c.walls.forEach((x) => x.style !== "rim" && add("wall"));
  for (const z of c.zones)
    if (!["stone", "green", "fairway", "rough"].includes(z.kind)) add(z.kind === "mound" ? (z.strength > 0 ? "hill" : "dip") : z.kind);
  if (c.wind) add("wind");
  c.wild?.platforms.forEach((p) => add(p.kind));
  c.wild?.traffic.forEach((t) => add(t.skin));
  c.wild?.tides.forEach(() => add("tide"));
  c.wild?.cannons.forEach(() => add("cannon"));
  c.wild?.planets.forEach(() => add("planet"));
  c.wild?.kegs?.forEach(() => add("keg"));
  c.wild?.surge?.forEach(() => add("surge"));
  c.wild?.fog?.forEach((bank) => add("fog", bank.length / 4));
  for (const k of ["foot", "light", "table", "trace", "float"] as const) if (c.wild?.[k]) add(k, 3);
  return n;
}

const squash = (x: number, half: number) => 1 - dexp((-x / half) * LN2);

export function craze(c: Course, stations: Station[], open: number[], skips: { share: number }[], w = compile(c)): Craze {
  const r = rng(977);
  const spots: Craze["spots"] = [];
  let bits = 0,
    out = 0;
  for (const st of stations) {
    const seen = new Map<string, number>();
    for (let k = 0; k < HANDS.throws; k++) {
      const wait = Math.floor(r() * HANDS.wait * TPS);
      const { end, how } = throwBall(c, w, st.at, st.a + bell(r) * HANDS.angle, st.p * (1 + bell(r) * HANDS.power), st.tick + wait);
      const key = how === "rest" ? `${Math.floor(end.x / HANDS.cell)},${Math.floor(end.y / HANDS.cell)}` : how;
      seen.set(key, (seen.get(key) ?? 0) + 1);
      if (how === "out") out++;
      spots.push({ at: st.at, end, out: how === "out" });
    }
    bits += entropy(seen.values());
  }
  const n = Math.max(1, stations.length);
  const surprise = bits / n;
  const kinds = [...features(c).values()].map((x) => dlog(1 + x));
  const variety = kinds.length ? dexp(entropy(kinds) * LN2) : 0;
  const timing = open.reduce((a, q) => a + (q > 0 && q < 1 ? entropy([q, 1 - q]) : 0), 0);
  const turns = new Map<number, number>();
  for (const s of stations) {
    const k = Math.floor(((s.a / DTWO_PI + 2) % 1) * 12);
    turns.set(k, (turns.get(k) ?? 0) + 1);
  }
  const shape = entropy(turns.values());
  const rings = c.greens.filter((g, i) => c.greens.some((o, j) => j !== i && inPoly(g.poly[0], o.poly))).length;
  const choice = skips.reduce((a, s) => a + s.share * 2, 0) + dlog(1 + rings) / LN2;
  const score =
    100 *
    (0.16 * squash(surprise, 1.8) +
      0.16 * squash(bits, 8) +
      0.24 * squash(variety, 5) +
      0.16 * squash(timing, 1.6) +
      0.12 * squash(shape, 1.6) +
      0.16 * squash(choice, 1));
  return { score, surprise, bits, variety, timing, shape, choice, out: out / (n * HANDS.throws), spots };
}
