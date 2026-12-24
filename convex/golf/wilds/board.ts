import {
  closest,
  inPoly,
  v,
  type Block,
  type Bumper,
  type Course,
  type Ground,
  type Mover,
  type Portal,
  type Prop,
  type PropKind,
  type Theme,
  type Vec,
  type Wall,
  type Zone,
} from "../engine";
import { dcos, dsin, hyp } from "../dmath";
import { box, capsule, disk, Field, G, randOf, trace, type Rand } from "../field";
import type { Decor, Sign, Wild } from "../wild";
import type { Skip } from "./skips";

export const RHO = 0.6;

export type LegKind = "roll" | "ride" | "cannon" | "portal";
export type Leg = { kind: LegKind; from: Vec; to: Vec; piece: string };
type Shape = { bb: [number, number, number, number]; f: (x: number, y: number) => number };
type Land = Shape & { rail: boolean; tag: string; cut?: boolean };
type Foot = { a: Vec; b: Vec; r: number; tag: number };

export type Biome = {
  key: string;
  theme: Theme;
  off: Ground;
  surface?: Ground;
  plank: Ground;
  soft: Ground;
  tree: PropKind;
  rail: number;
  links: [string, number][];
  rooms: [string, number][];
  turns: number[];
  names: [string[], string[]];
};

export const seg = (p: Vec, a: Vec, b: Vec) => {
  const q = closest(p, a, b);
  return hyp(p.x - q.x, p.y - q.y);
};
const cross = (o: Vec, a: Vec, b: Vec) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
export function segGap(a: Vec, b: Vec, c: Vec, d: Vec) {
  const hit = cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;
  return hit ? 0 : Math.min(seg(a, c, d), seg(b, c, d), seg(c, a, b), seg(d, a, b));
}

export class Frame {
  readonly f: Vec;
  readonly l: Vec;
  constructor(
    readonly o: Vec,
    readonly deg: number,
  ) {
    const a = (deg * Math.PI) / 180;
    this.f = v(dcos(a), dsin(a));
    this.l = v(this.f.y, -this.f.x);
  }
  at(f: number, l = 0) {
    return v(this.o.x + this.f.x * f + this.l.x * l, this.o.y + this.f.y * f + this.l.y * l);
  }
  rect(f0: number, f1: number, l0: number, l1: number) {
    return [this.at(f0, l0), this.at(f1, l0), this.at(f1, l1), this.at(f0, l1)];
  }
}

export class Board {
  rand: Rand;
  lands: Land[] = [];
  cuts: Shape[] = [];
  zones: Zone[] = [];
  walls: Wall[] = [];
  blocks: Block[] = [];
  props: Prop[] = [];
  bumpers: Bumper[] = [];
  movers: Mover[] = [];
  portals: Portal[] = [];
  mines: Vec[] = [];
  boxes: Vec[] = [];
  decor: Decor[] = [];
  signs: Sign[] = [];
  skips: Skip[] = [];
  wild: Wild = { platforms: [], traffic: [], tides: [], cannons: [], planets: [] };
  feet: Foot[] = [];
  taken: { c: Vec; r: number }[] = [];
  legs: Leg[] = [];
  pads: { c: Vec; r: number }[] = [];
  spares: { c: Vec; r: number }[] = [];
  pieces: string[] = [];
  step = 0;
  scale = 1;
  tight = false;
  warps = false;
  constructor(
    readonly biome: Biome,
    seed: number,
    readonly fierce: number,
  ) {
    this.rand = randOf(seed);
  }

  land(s: Shape, rail = false, tag = "") {
    this.lands.push({ ...s, rail, tag });
  }
  carve(s: Shape) {
    this.lands.push({ ...s, rail: false, tag: "cut", cut: true });
  }
  strip(a: Vec, b: Vec, hw: number, rail = false, tag = "") {
    this.land(box(a, b, hw, 0, 0), rail, tag);
  }
  foot(a: Vec, b: Vec, r: number) {
    this.feet.push({ a, b, r, tag: this.step });
  }
  roomFor(a: Vec, b: Vec, r: number, gap = 2.2) {
    return this.feet.every((f) => f.tag >= this.step - 1 || segGap(a, b, f.a, f.b) > r + f.r + gap);
  }
  take(c: Vec, r: number) {
    this.taken.push({ c, r });
  }
  on(p: Vec) {
    let best = -Infinity;
    for (const s of this.lands) best = s.cut ? Math.min(best, -s.f(p.x, p.y)) : Math.max(best, s.f(p.x, p.y));
    for (const s of this.cuts) best = Math.min(best, -s.f(p.x, p.y));
    return best;
  }
  offLine(p: Vec, r: number) {
    return this.legs.every((g) => g.kind === "ride" || seg(p, g.from, g.to) > r + RHO + 0.38 + 0.05);
  }
  busy(p: Vec, r: number) {
    return this.taken.some((t) => hyp(t.c.x - p.x, t.c.y - p.y) < t.r + r);
  }
  fits(p: Vec, r: number, edge = 0.5) {
    return this.on(p) > r + edge && this.offLine(p, r) && !this.busy(p, r + 0.2);
  }
  pad(c: Vec, r: number, shape = this.rand.pick(["disk", "box", "blob", "blob"])) {
    const rail = this.rand.chance(this.biome.rail);
    const { R } = this.rand;
    if (shape === "disk") this.land(disk(c, r), rail, "pad");
    else if (shape === "box") {
      const a = R(0, 180),
        fr = new Frame(c, this.biome.key === "city" || this.biome.key === "server" ? 0 : Math.round(a / 15) * 15);
      const h = r * R(0.78, 0.92);
      this.land(box(fr.at(-h), fr.at(h), r * R(0.78, 0.92), 0, 0, 1.2), rail, "pad");
    } else {
      this.land(disk(c, r * 0.86), rail, "pad");
      const n = this.rand.pick([3, 4, 5]),
        a0 = R(0, 360);
      for (let k = 0; k < n; k++) {
        const fr = new Frame(c, a0 + (k * 360) / n + R(-18, 18));
        this.land(disk(fr.at(r * R(0.42, 0.56)), r * R(0.48, 0.62)), rail, "pad");
      }
    }
    this.pads.push({ c, r });
    this.foot(c, c, r + 0.4);
  }
  leg(from: Vec, to: Vec, piece: string, kind: LegKind = "roll") {
    this.legs.push({ kind, from, to, piece });
  }
}

const RAIL_ROOM = RHO + 0.38 + 0.2 + 0.12;
const ownerRail = (b: Board, p: Vec) => {
  if (b.legs.some((g) => g.kind !== "ride" && seg(p, g.from, g.to) < RAIL_ROOM)) return false;
  let best = -Infinity,
    rail = false;
  for (const s of b.lands) {
    if (s.cut) continue;
    if (p.x < s.bb[0] - 1 || p.y < s.bb[1] - 1 || p.x > s.bb[2] + 1 || p.y > s.bb[3] + 1) continue;
    const d = s.f(p.x, p.y);
    if (d > best) {
      best = d;
      rail = s.rail;
    }
  }
  for (const s of b.cuts) if (Math.abs(s.f(p.x, p.y)) < 0.4) rail = false;
  return rail;
};

function rails(b: Board, loop: Vec[]): Vec[][] {
  const dense: Vec[] = [];
  loop.forEach((p, i) => {
    const q = loop[(i + 1) % loop.length];
    const n = Math.max(1, Math.ceil(hyp(q.x - p.x, q.y - p.y) / 0.5));
    for (let k = 0; k < n; k++) dense.push(v(p.x + ((q.x - p.x) * k) / n, p.y + ((q.y - p.y) * k) / n));
  });
  const on = dense.map((p) => ownerRail(b, p));
  if (on.every(Boolean)) return [[...loop, loop[0]]];
  const start = on.findIndex((x, i) => !x && on[(i + 1) % on.length]);
  if (start < 0) return [];
  const runs: Vec[][] = [];
  let run: Vec[] = [];
  for (let k = 1; k <= dense.length; k++) {
    const i = (start + k) % dense.length;
    if (on[i]) run.push(dense[i]);
    else {
      if (run.length > 3) runs.push(run);
      run = [];
    }
  }
  if (run.length > 3) runs.push(run);
  return runs.map((r) => thin(r));
}

function thin(pts: Vec[], tol = 0.06): Vec[] {
  if (pts.length < 3) return pts;
  let worst = 0,
    at = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = seg(pts[i], pts[0], pts[pts.length - 1]);
    if (d > worst) {
      worst = d;
      at = i;
    }
  }
  if (worst < tol) return [pts[0], pts[pts.length - 1]];
  return [...thin(pts.slice(0, at + 1), tol), ...thin(pts.slice(at), tol).slice(1)];
}

const EDGE = 7;
export function toCourse(b: Board, id: string, name: string): Course {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const s of b.lands) {
    if (s.cut) continue;
    x0 = Math.min(x0, s.bb[0]);
    y0 = Math.min(y0, s.bb[1]);
    x1 = Math.max(x1, s.bb[2]);
    y1 = Math.max(y1, s.bb[3]);
  }
  x0 -= EDGE;
  y0 -= EDGE;
  x1 += EDGE;
  y1 += EDGE;
  const F = new Field(x0, y0, Math.ceil((x1 - x0) / G) + 1, Math.ceil((y1 - y0) / G) + 1);
  for (const s of b.lands) F.apply(s.bb, s.f, s.cut);
  for (const s of b.cuts) F.apply(s.bb, s.f, true);
  const loops = trace(F, 2);
  const walls: Wall[] = [
    ...loops.flatMap((l) => rails(b, l)).map((pts) => ({ pts, w: 0.4, h: 0.6, style: "rim" as const, bounce: 0.7 })),
    ...b.walls,
  ];
  const tee = b.legs[0].from,
    cup = b.legs[b.legs.length - 1].to;
  const c: Course = {
    id,
    name,
    course: "Generated",
    theme: b.biome.theme,
    par: b.legs.filter((g) => g.kind === "roll").length + (b.wild.fog?.length ?? 0),
    w: x1 - x0,
    h: y1 - y0,
    tee,
    cup,
    off: b.biome.off,
    ...(b.biome.surface ? { surface: b.biome.surface } : {}),
    greens: loops.map((poly) => ({ poly, rim: false })),
    zones: b.zones,
    walls,
    blocks: b.blocks,
    props: b.props,
    bumpers: b.bumpers,
    movers: b.movers,
    portals: b.portals,
    wells: [],
    lamps: [],
    boxes: b.boxes,
    mines: b.mines,
    wild: { ...b.wild, decor: b.decor, signs: b.signs },
  };
  return shifted(c, [...b.legs, ...b.skips], -x0, -y0);
}

const isPath = (q: unknown): q is Vec[] =>
  Array.isArray(q) && q.length > 0 && typeof q[0] === "object" && !!q[0] && "x" in q[0] && "y" in q[0];
export function shifted(c: Course, lines: { from: Vec; to: Vec; mouth?: Vec }[], dx: number, dy: number): Course {
  const seen = new Set<object>();
  const move = (o: unknown): void => {
    if (!o || typeof o !== "object" || seen.has(o)) return;
    seen.add(o);
    if (Array.isArray(o))
      return o.forEach((q: unknown, i) => {
        if (isPath(q)) o[i] = q.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy }));
        else move(q);
      });
    const r = o as Record<string, unknown>;
    for (const k of Object.keys(r)) {
      if (k === "dir" || k === "size") continue;
      const x = r[k];
      if (x && typeof x === "object" && "x" in x && "y" in x) {
        const q = x as Vec;
        r[k] = v(q.x + dx, q.y + dy);
      } else if (Array.isArray(x) && x.length && typeof x[0] === "object" && x[0] && "x" in x[0] && "y" in x[0])
        r[k] = (x as Vec[]).map((q) => ({ ...q, x: q.x + dx, y: q.y + dy }));
      else move(x);
    }
  };
  move(c);
  lines.forEach((g) => {
    g.from = v(g.from.x + dx, g.from.y + dy);
    g.to = v(g.to.x + dx, g.to.y + dy);
    if (g.mouth) g.mouth = v(g.mouth.x + dx, g.mouth.y + dy);
  });
  tidy([c, lines]);
  return c;
}

const FINE = 1e5;
const near = (x: number) => (Number.isInteger(x) ? x : Math.round(x * FINE) / FINE);
export function tidy(o: unknown): void {
  if (!o || typeof o !== "object") return;
  for (const [k, x] of Object.entries(o)) {
    if (typeof x === "number") (o as Record<string, unknown>)[k] = near(x);
    else tidy(x);
  }
}

export const inside = (p: Vec, poly: Vec[]) => inPoly(p, poly);
export { capsule, disk, box };
