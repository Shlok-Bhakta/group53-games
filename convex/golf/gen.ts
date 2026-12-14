import {
  BALL_R,
  closest,
  compile,
  edges,
  groundAt,
  HAZARDS,
  inPoly,
  rng,
  sliderGap,
  sliderRect,
  v,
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
  type WallStyle,
  type Wind,
  type World,
  type Zone,
} from "./engine";
import { datan2, dcos, dsin, hyp } from "./dmath";
import { blob, circle, rect } from "./shapes";
import { withTees } from "./holes";
import { distanceField, reachable } from "./distance";
import { playHole, TIMING, trailOf, type Shot } from "./bot";
import { walkToCup } from "./checkpoints";
import { G, Field, along, capsule, curve, disk, mix, randOf, trace, type Layout, type Rand, type Sample } from "./field";
import { LAYOUTS, MINI, pill } from "./layouts";

export type GenOpts = { seed: number; n: number; terrain: number; style: number; hazards: number };
type Biome = "grass" | "ice" | "canyon";
const BIOMES: Biome[] = ["grass", "ice", "canyon"];
const SCENERY: Record<Biome, PropKind> = { grass: "bush", ice: "snowman", canyon: "cactus" };
const PIT: Record<Biome, Ground> = { grass: "water", ice: "water", canyon: "void" };
type Build = {
  rand: Rand;
  biome: Biome;
  ice: boolean;
  open: boolean;
  hazards: number;
  lay: Layout;
  inside: (p: Vec, margin?: number) => boolean;
  edge: (p: Vec) => number;
  bumpers: Bumper[];
  walls: Wall[];
  zones: Zone[];
  movers: Mover[];
  mines: Vec[];
  portals: Portal[];
  props: Prop[];
  boxes: Vec[];
  taken: { c: Vec; r: number }[];
};
const drowned = (b: Build, p: Vec) => b.zones.some((z) => HAZARDS.includes(z.kind as Ground) && inPoly(p, z.poly));
const free = (b: Build, p: Vec, r: number) =>
  b.taken.every((t) => hyp(t.c.x - p.x, t.c.y - p.y) > t.r + r) && b.inside(p, r) && !drowned(b, p);
const take = (b: Build, p: Vec, r: number) => b.taken.push({ c: p, r });
const roomy = (b: Build, p: Vec, r: number) => b.taken.every((t) => hyp(t.c.x - p.x, t.c.y - p.y) > t.r + r) && !drowned(b, p);

const RIM = 0.2;
const MOVERS = 2;
export const SWEEP = { w: 0.4, gap: 2 * BALL_R + 0.3, hinge: 1.6, longest: 5.5 };
const CRATE = { across: 0.8, least: 0.8 };
const MILL = { mouth: 2.8, w: 1, arms: [3, 4] };
const TIMED = { often: 0.4, kinds: ["turnstile", "sweeper", "windmill", "crate", "spinner"], tries: 3 };
const STRAIGHT = 0.95;
const roomForMover = (b: Build) => b.movers.length < MOVERS && !b.open;

function straight(b: Build, t: number, half: number, at = STRAIGHT) {
  const P = b.lay.path,
    i = Math.round(t * (P.length - 1)),
    s = P[i];
  if (i - half < 0 || i + half > P.length - 1) return false;
  for (let j = i - half; j <= i + half; j++) if (P[j].dx * s.dx + P[j].dy * s.dy < at) return false;
  return true;
}

const armAt = (at: Vec, dir: Vec, a: number, d: number) =>
  v(at.x + (dir.x * dcos(a) - dir.y * dsin(a)) * d, at.y + (dir.x * dsin(a) + dir.y * dcos(a)) * d);
function swept(at: Vec, dir: Vec, L: number, arc: number): Vec[] {
  const out: Vec[] = [];
  const turns = Math.max(2, Math.ceil((arc * 2 * L) / 0.8));
  for (let k = 0; k <= turns; k++) {
    const a = -arc + (2 * arc * k) / turns;
    for (let d = 0; d <= L + 1e-9; d += 0.5) out.push(armAt(at, dir, a, Math.min(d, L)));
    out.push(armAt(at, dir, a, L));
  }
  return out;
}
function onPath(b: Build, t: number, off = 0) {
  const P = b.lay.path,
    s = P[Math.max(0, Math.min(P.length - 1, Math.round(t * (P.length - 1))))];
  return { p: v(s.x - s.dy * off * s.hw, s.y + s.dx * off * s.hw), s };
}

const OBSTACLES: Record<string, (b: Build) => boolean> = {
  bumper: (b) => {
    const { p } = onPath(b, b.rand.R(0.3, 0.75), b.rand.R(-0.35, 0.35));
    const r = b.rand.R(0.75, 1.1);
    if (!free(b, p, r + 1.6)) return false;
    b.bumpers.push({ at: p, r, kick: 5 });
    take(b, p, r + 0.4);
    return true;
  },
  cluster: (b) => {
    const room = b.lay.rooms.length ? b.rand.pick(b.lay.rooms) : null;
    if (!room || room.r < 3) return false;
    const n = b.rand.pick([2, 3, 3, 4]),
      rad = Math.min(room.r - 1.2, b.rand.R(2.2, 3.5)),
      a0 = b.rand.R(0, Math.PI * 2);
    const pts = Array.from({ length: n }, (_, k) =>
      v(room.c.x + dcos(a0 + (k * Math.PI * 2) / n) * rad, room.c.y + dsin(a0 + (k * Math.PI * 2) / n) * rad),
    );
    if (!pts.every((p) => free(b, p, 2.1))) return false;
    for (const p of pts) {
      b.bumpers.push({ at: p, r: 0.8, kick: 5 });
      take(b, p, 1.2);
    }
    return true;
  },
  baffle: (b) => {
    const legs = b.lay.legs.filter((l) => hyp(l.b.x - l.a.x, l.b.y - l.a.y) > 12);
    if (!legs.length || b.open) return false;
    const leg = b.rand.pick(legs),
      n = b.rand.chance(0.5) ? 2 : 1;
    const dx = leg.b.x - leg.a.x,
      dy = leg.b.y - leg.a.y,
      Lg = hyp(dx, dy),
      ux = dx / Lg,
      uy = dy / Lg;
    let side = b.rand.pick([-1, 1]);
    const made: Wall[] = [];
    for (let k = 0; k < n; k++) {
      const t = n === 1 ? b.rand.R(0.4, 0.6) : k === 0 ? 0.35 : 0.68;
      const c = v(leg.a.x + dx * t, leg.a.y + dy * t);
      const cover = leg.hw * 2 * b.rand.R(0.55, 0.68);
      const edge = v(c.x - uy * side * (leg.hw - 0.1), c.y + ux * side * (leg.hw - 0.1));
      const tip = v(edge.x + uy * side * cover, edge.y - ux * side * cover);
      if (!free(b, c, 1)) return false;
      made.push({ pts: [edge, tip], w: 0.5, h: 0.6, style: b.ice ? "ice" : "wood" });
      side = -side;
    }
    b.walls.push(...made);
    for (const w of made) for (const q of beads(w.pts[0], w.pts[1])) take(b, q, 1.4);
    return true;
  },
  pad: (b) => {
    const { p, s } = onPath(b, b.rand.R(0.15, 0.55), b.rand.R(-0.3, 0.3));
    if (!free(b, p, 1.9)) return false;
    b.zones.push({
      kind: "boost",
      poly: rect(p.x - 1.3, p.y - 1.3, 2.6, 2.6),
      dir: v(Math.round(s.dx * 1e6) / 1e6, Math.round(s.dy * 1e6) / 1e6),
      strength: 45,
    });
    take(b, p, 1.9);
    return true;
  },
  sand: (b) => {
    const { p } = onPath(b, b.rand.R(0.78, 0.9), b.rand.pick([-0.6, 0.6]));
    const rx = b.rand.R(1.4, 2.4),
      ry = b.rand.R(1.2, 2);
    if (!free(b, p, Math.max(rx, ry) + 0.4)) return false;
    b.zones.push({ kind: b.ice ? "snow" : "sand", poly: blob(p.x, p.y, rx, ry, Math.floor(b.rand.R(1, 99)), 0.12, 20) });
    take(b, p, Math.max(rx, ry));
    return true;
  },
  pond: (b) => {
    const { p, s } = onPath(b, b.rand.R(0.3, 0.7), 0);
    if (s.hw < 3.4) return false;
    const side = b.rand.pick([-1, 1]),
      cover = s.hw * b.rand.R(0.8, 1.1);
    const c = v(p.x - s.dy * side * (s.hw - cover / 2 + 0.6), p.y + s.dx * side * (s.hw - cover / 2 + 0.6));
    const len = b.rand.R(3, 6);
    if (!free(b, c, cover / 2 + 0.6)) return false;
    const ang = datan2(s.dy, s.dx);
    const poly = blob(0, 0, len / 2, cover / 2, Math.floor(b.rand.R(1, 99)), 0.1, 24).map((q) =>
      v(c.x + q.x * dcos(ang) - q.y * dsin(ang), c.y + q.x * dsin(ang) + q.y * dcos(ang)),
    );
    b.zones.push({ kind: PIT[b.biome], poly });
    take(b, c, Math.max(len, cover) / 2 + 0.6);
    return true;
  },
  pit: (b) => {
    const { p } = onPath(b, b.rand.R(0.3, 0.75), b.rand.pick([-0.5, 0.5]));
    const rx = b.rand.R(1.3, 2),
      ry = b.rand.R(1.1, 1.7);
    if (b.hazards === 0 || !free(b, p, Math.max(rx, ry) + 1.2)) return false;
    b.zones.push({ kind: PIT[b.biome], poly: blob(p.x, p.y, rx, ry, Math.floor(b.rand.R(1, 99)), 0.12, 20) });
    take(b, p, Math.max(rx, ry) + 0.4);
    return true;
  },
  posts: (b) => {
    const want = b.rand.pick([2, 3, 3, 4]);
    let made = 0;
    for (let k = 0; k < 14 && made < want; k++) {
      const { p } = onPath(b, b.rand.R(0.25, 0.8), b.rand.R(-0.75, 0.75));
      const r = b.rand.R(0.6, 1.1);
      if (!free(b, p, r + 1.5)) continue;
      b.props.push(scenery(b.rand, b.biome, p, r));
      take(b, p, r + 0.5);
      made++;
    }
    return made > 0;
  },
  deflector: (b) => {
    const { p, s } = onPath(b, b.rand.R(0.3, 0.75), b.rand.R(-0.4, 0.4));
    const half = b.rand.R(1.4, 2.4),
      ang = datan2(s.dy, s.dx) + b.rand.pick([-1, 1]) * b.rand.R(0.5, 1.05);
    const a = v(p.x - dcos(ang) * half, p.y - dsin(ang) * half),
      z = v(p.x + dcos(ang) * half, p.y + dsin(ang) * half);
    if (b.open || !beads(a, z).every((q) => free(b, q, 1.5))) return false;
    b.walls.push({ pts: [a, z], w: 0.5, h: 0.6, style: "wood" });
    for (const q of beads(a, z)) take(b, q, 1.3);
    return true;
  },
  ice: (b) => {
    const { p, s } = onPath(b, b.rand.R(0.3, 0.7), 0);
    const len = b.rand.R(4, 9);
    if (!b.taken.every((t) => hyp(t.c.x - p.x, t.c.y - p.y) > t.r + 1)) return false;
    const ang = datan2(s.dy, s.dx),
      hw = s.hw + 1;
    const poly = [v(-len / 2, -hw), v(len / 2, -hw), v(len / 2, hw), v(-len / 2, hw)].map((q) =>
      v(p.x + q.x * dcos(ang) - q.y * dsin(ang), p.y + q.x * dsin(ang) + q.y * dcos(ang)),
    );
    b.zones.push({ kind: "ice", poly });
    return true;
  },
  spinner: (b) => {
    const room = b.lay.rooms.find((r) => r.r >= 3.6);
    if (!room || !roomForMover(b)) return false;
    const L = Math.min(room.r - 0.9, b.edge(room.c) - RIM - SWEEP.w / 2 - SWEEP.gap - 0.15, b.rand.R(2.6, 3.6));
    if (L < 2 || !free(b, room.c, L + 0.6)) return false;
    b.movers.push({
      kind: "spinner",
      at: room.c,
      L,
      arms: b.rand.pick([2, 3]),
      omega: b.rand.pick([-1, 1]) * b.rand.R(1.2, 2),
      w: SWEEP.w,
    });
    take(b, room.c, L + 0.6);
    return true;
  },
  turnstile: (b) => {
    if (!roomForMover(b)) return false;
    const t = b.rand.R(0.3, 0.72);
    const { s } = onPath(b, t, 0);
    const p = v(s.x, s.y);
    const L = Math.min(b.edge(p) - RIM - SWEEP.w / 2 - SWEEP.gap - 0.15, SWEEP.longest);
    if (!straight(b, t, 3) || L < 1.6 || !b.inside(p) || !roomy(b, p, L + 0.8)) return false;
    b.movers.push({
      kind: "spinner",
      at: p,
      L,
      arms: b.rand.pick([2, 3, 4]),
      omega: b.rand.pick([-1, 1]) * b.rand.R(1, 1.6),
      w: SWEEP.w,
    });
    take(b, p, L + 0.6);
    return true;
  },
  sweeper: (b) => {
    if (!roomForMover(b)) return false;
    const t = b.rand.R(0.3, 0.72);
    const { s } = onPath(b, t, 0);
    const side = b.rand.pick([-1, 1]);
    const n = v(-s.dy * side, s.dx * side);
    const e = b.edge(v(s.x, s.y));
    const at = v(s.x + n.x * (e - SWEEP.hinge), s.y + n.y * (e - SWEEP.hinge));
    const L = Math.min(SWEEP.longest, 2 * e - SWEEP.hinge - RIM - SWEEP.w / 2 - SWEEP.gap - 0.2);
    if (!straight(b, t, 4) || L < 2.5) return false;
    const dir = v(-n.x, -n.y);
    const arc = b.rand.R(1, 1.25);
    const sweep = swept(at, dir, L, arc);
    if (!sweep.every((q) => b.inside(q, -0.6 + RIM + SWEEP.w / 2 + SWEEP.gap) && roomy(b, q, SWEEP.w / 2 + 0.6))) return false;
    b.movers.push({ kind: "sweeper", at, dir, L, arc, period: b.rand.R(2.6, 3.8), phase: b.rand.r(), w: SWEEP.w });
    for (const q of sweep) take(b, q, 0.6);
    return true;
  },
  windmill: (b) => {
    const legs = b.lay.legs.filter((l) => hyp(l.b.x - l.a.x, l.b.y - l.a.y) > 10);
    if (!legs.length || !roomForMover(b)) return false;
    const leg = b.rand.pick(legs),
      t = b.rand.R(0.6, 0.8);
    const dx = leg.b.x - leg.a.x,
      dy = leg.b.y - leg.a.y,
      Lg = hyp(dx, dy),
      n = v(-dy / Lg, dx / Lg);
    const c = v(leg.a.x + dx * t, leg.a.y + dy * t);
    const e = b.edge(c);
    if (!b.inside(c) || e < MILL.mouth / 2 + MILL.w + 1 || !roomy(b, c, 2.6)) return false;
    const half = MILL.mouth / 2;
    const tip = (k: number, d: number) => v(c.x + n.x * k * d, c.y + n.y * k * d);
    const walls: Wall[] = [-1, 1].map((k) => ({ pts: [tip(k, e - 0.1), tip(k, half)], w: MILL.w, h: 0.6, style: "wood" }));
    if (!walls.every((w) => beads(w.pts[0], w.pts[1]).every((q) => roomy(b, q, 1)))) return false;
    b.walls.push(...walls);
    b.movers.push({
      kind: "windmill",
      hub: c,
      L: Math.min(e * 0.9, 4),
      arms: b.rand.pick(MILL.arms),
      omega: b.rand.pick([-1, 1]) * b.rand.R(0.9, 1.4),
      mouth: [tip(-1, half), tip(1, half)],
      height: 2.7,
    });
    for (const w of walls) for (const q of beads(w.pts[0], w.pts[1])) take(b, q, 1.4);
    take(b, c, 2);
    return true;
  },
  crate: (b) => {
    const legs = b.lay.legs.filter((l) => hyp(l.b.x - l.a.x, l.b.y - l.a.y) > 10);
    if (!legs.length || !roomForMover(b)) return false;
    const leg = b.rand.pick(legs),
      t = b.rand.R(0.4, 0.65);
    const dx = leg.b.x - leg.a.x,
      dy = leg.b.y - leg.a.y,
      Lg = hyp(dx, dy),
      ux = dx / Lg,
      uy = dy / Lg;
    const c = v(leg.a.x + dx * t, leg.a.y + dy * t);
    const reach = Math.min(leg.hw - 1.1, b.edge(c) - RIM - CRATE.across - SWEEP.gap - 0.1);
    if (reach < CRATE.least || !free(b, c, 2.2)) return false;
    const crate: Mover = {
      kind: "slider",
      a: v(c.x - uy * reach, c.y + ux * reach),
      b: v(c.x + uy * reach, c.y - ux * reach),
      size: v(Math.abs(ux) > 0.5 ? 1.6 : 1.4, Math.abs(ux) > 0.5 ? 1.4 : 1.6),
      period: b.rand.R(2.6, 4),
      phase: b.rand.r(),
    };
    if (crateEdges(crate).some((p) => b.edge(p) - RIM < SWEEP.gap)) return false;
    b.movers.push(crate);
    take(b, c, 2);
    return true;
  },
  slope: (b) => {
    const side = b.rand.pick([-1, 1]);
    return tilted(b, b.rand.R(0.3, 0.7), b.rand.R(5, 9), (s) => v(-s.dy * side, s.dx * side), b.rand.R(4, 7));
  },
  rise: (b) => tilted(b, b.rand.R(0.3, 0.7), b.rand.R(4, 7), (s) => v(-s.dx, -s.dy), b.rand.R(6, 10)),
  drop: (b) => tilted(b, b.rand.R(0.25, 0.6), b.rand.R(5, 9), (s) => v(s.dx, s.dy), b.rand.R(6, 10)),
  valley: (b) => spine(b, (hw) => Math.min(hw, 4.5), -b.rand.R(4, 7)),
  ridge: (b) => spine(b, (hw) => hw * 0.75, b.rand.R(5, 8)),
  mound: (b) => {
    const bowl = b.rand.chance(0.5);
    const t = b.rand.R(0.4, 0.7);
    const { p } = bowl ? { p: b.lay.path[b.lay.path.length - 1] } : onPath(b, t, b.rand.R(-0.3, 0.3));
    const radius = b.rand.R(2.5, 4);
    if (!bowl && (!free(b, p, 1) || !unbent(b, t, radius))) return false;
    const poly = circle(p.x, p.y, radius, 20);
    if (stacks(b, poly)) return false;
    b.zones.push({
      kind: "mound",
      poly,
      center: p,
      radius,
      strength: bowl ? -b.rand.R(3, 5) : b.rand.R(5, 9),
    });
    return true;
  },
  mines: (b) => {
    let n = 0;
    for (let k = 0; k < 12 && n < 3; k++) {
      const { p } = onPath(b, b.rand.R(0.25, 0.8), b.rand.R(-0.8, 0.8));
      if (!free(b, p, 1.6) || onPatch(b, p)) continue;
      b.mines.push(p);
      take(b, p, 1.3);
      n++;
    }
    return n > 0;
  },
};
const MENU_MINI = [
  "bumper",
  "bumper",
  "baffle",
  "pad",
  "sand",
  "pond",
  "cluster",
  "slope",
  "rise",
  "drop",
  "valley",
  "ridge",
  "mound",
  "spinner",
  "crate",
  "turnstile",
  "sweeper",
  "windmill",
  "ice",
  "mines",
  "posts",
  "posts",
  "deflector",
  "deflector",
];
const MENU_ICE = [
  "bumper",
  "ice",
  "ice",
  "baffle",
  "sand",
  "pond",
  "slope",
  "rise",
  "valley",
  "cluster",
  "pad",
  "mound",
  "crate",
  "spinner",
  "turnstile",
  "sweeper",
  "posts",
  "deflector",
];
const MENU_CANYON = [
  "bumper",
  "baffle",
  "pad",
  "sand",
  "pit",
  "pit",
  "cluster",
  "slope",
  "rise",
  "rise",
  "drop",
  "valley",
  "ridge",
  "mound",
  "spinner",
  "crate",
  "turnstile",
  "sweeper",
  "windmill",
  "mines",
  "posts",
  "posts",
  "deflector",
];

const MENU: Record<Biome, readonly string[]> = { grass: MENU_MINI, ice: MENU_ICE, canyon: MENU_CANYON };

const WINDS = { often: [0.3, 0.5, 0.7], inTheOpen: 0.2, blows: [2, 2, 4, 4, 6], points: 16 };
function windFor(rand: Rand, hazards: number, open: boolean): Wind | null {
  if (!rand.chance(WINDS.often[hazards] + (open ? WINDS.inTheOpen : 0))) return null;
  const a = (Math.floor(rand.r() * WINDS.points) * Math.PI * 2) / WINDS.points;
  return { dir: v(Math.round(dcos(a) * 1e6) / 1e6, Math.round(dsin(a) * 1e6) / 1e6), strength: rand.pick(WINDS.blows) };
}

const BEAD = 1.2;
function beads(a: Vec, z: Vec, step = BEAD): Vec[] {
  const n = Math.max(1, Math.ceil(hyp(z.x - a.x, z.y - a.y) / step));
  return Array.from({ length: n + 1 }, (_, k) => v(a.x + ((z.x - a.x) * k) / n, a.y + ((z.y - a.y) * k) / n));
}

function scenery(rand: Rand, biome: Biome, at: Vec, r: number): Prop {
  return { kind: rand.chance(0.6) ? "rock" : SCENERY[biome], at: v(at.x, at.y), r, h: 1.4, solid: true, seed: Math.floor(rand.R(1, 999)) };
}

function across(p: Vec, s: { dx: number; dy: number }, len: number, hw: number): Vec[] {
  const ang = datan2(s.dy, s.dx);
  return [v(-len / 2, -hw), v(len / 2, -hw), v(len / 2, hw), v(-len / 2, hw)].map((q) =>
    v(p.x + q.x * dcos(ang) - q.y * dsin(ang), p.y + q.x * dsin(ang) + q.y * dcos(ang)),
  );
}
const BEND_ROOM = 3;
const graded = (z: Zone) => z.kind === "slope" || z.kind === "mound";
const stacks = (b: Build, poly: Vec[]) => b.zones.some((z) => graded(z) && overlaps(z.poly, poly));
const unbent = (b: Build, t: number, reach: number) => straight(b, t, Math.ceil(reach + BEND_ROOM), BENT);
function tilted(b: Build, t: number, len: number, downhill: (s: Sample) => Vec, strength: number) {
  const { p, s } = onPath(b, t, 0);
  if (!b.taken.every((k) => hyp(k.c.x - p.x, k.c.y - p.y) > k.r + 1)) return false;
  const poly = across(p, s, len, s.hw + 1);
  if (stacks(b, poly) || !unbent(b, t, len / 2)) return false;
  b.zones.push({ kind: "slope", poly, dir: downhill(s), strength });
  return true;
}

const SPINE_BEND = 1;
function spine(b: Build, radiusFor: (hw: number) => number, strength: number) {
  const P = b.lay.path;
  const t0 = b.rand.R(0.2, 0.45),
    t1 = t0 + b.rand.R(0.2, 0.35);
  const i0 = Math.round(t0 * (P.length - 1)),
    i1 = Math.round(t1 * (P.length - 1));
  const a = P[i0],
    z = P[i1];
  if (hyp(z.x - a.x, z.y - a.y) < 5) return false;
  for (let i = i0; i <= i1; i++) {
    const q = closest(P[i], a, z);
    if (hyp(P[i].x - q.x, P[i].y - q.y) > SPINE_BEND) return false;
  }
  if (b.zones.some(graded)) return false;
  const radius = radiusFor(Math.min(a.hw, z.hw));
  b.zones.push({ kind: "mound", poly: pill(a, z, radius), center: v(a.x, a.y), to: v(z.x, z.y), radius, strength });
  return true;
}

const CAPE = { up: [30, 42], across: [27, 34], inner: 3.4 };
function fairway(rand: Rand, len: number, hazards: number) {
  const { R, pick } = rand;
  const Lh = 75 + len * 85,
    hw = R(3.6, 5);
  const shape = pick(["straight", "dogleg", "dogleg", "dogleg", "s", "s", "cape", "cape"]);
  const side = pick([-1, 1]);
  const up = R(CAPE.up[0], CAPE.up[1]) + len * 14,
    over = R(CAPE.across[0], CAPE.across[1]);
  const ctl: (Vec & { hw: number })[] =
    shape === "cape"
      ? [
          { x: 0, y: 0, hw },
          { x: 0, y: -up * 0.6, hw },
          { x: side * over * 0.12, y: -up, hw },
          { x: side * over * 0.5, y: -up - R(6, 10), hw: hw * 0.9 },
          { x: side * over * 0.88, y: -up, hw },
          { x: side * over, y: -up * 0.6, hw },
          { x: side * over, y: -up * R(0.12, 0.26), hw: hw + 0.5 },
        ]
      : shape === "straight"
        ? [
            { x: 0, y: 0, hw },
            { x: 0, y: -Lh * 0.5, hw },
            { x: R(-4, 4), y: -Lh, hw: hw + 0.5 },
          ]
        : shape === "dogleg"
          ? (() => {
              const a = Lh * R(0.5, 0.65),
                b = R(18, 32),
                c = R(6, 16);
              return [
                { x: 0, y: 0, hw },
                { x: 0, y: -a * 0.55, hw },
                { x: side * 2, y: -a, hw },
                { x: side * b * 0.55, y: -a - c * 0.7, hw: hw * 0.9 },
                { x: side * b, y: -a - c, hw: hw + 0.5 },
              ];
            })()
          : [
              { x: 0, y: 0, hw },
              { x: 0, y: -Lh * 0.28, hw },
              { x: side * R(12, 20), y: -Lh * 0.55, hw: hw * 0.9 },
              { x: side * R(-2, 6), y: -Lh * 0.82, hw },
              { x: side * R(-4, 4), y: -Lh, hw: hw + 0.5 },
            ];
  const bends = shape === "straight" ? 0 : shape === "dogleg" ? 1 : 2;
  const bay =
    shape === "cape"
      ? capsule(v((side * over) / 2, 9), v((side * over) / 2, -up * 0.62), over / 2 - hw - CAPE.inner, over / 2 - hw - CAPE.inner)
      : null;
  const raw = curve(ctl, 8);
  let run = 0;
  const widen = R(1.5, 3);
  const pts = raw.map((p, i) => {
    if (i) run += hyp(p.x - raw[i - 1].x, p.y - raw[i - 1].y);
    return { ...p, hw: p.hw + widen * Math.max(0, 1 - Math.abs(run - 60) / 15) };
  });
  const path = along(pts);
  const cup = path[path.length - 1];
  const tee = path[0];
  const rough = shape === "cape" ? R(4, 5.5) : R(4.5, 8.5);
  const zones: Zone[] = [];
  const fw = (F: Field, extra: number, cut = false) => {
    for (let i = 1; i < pts.length; i++) {
      const c = capsule(pts[i - 1], pts[i], pts[i - 1].hw + extra, pts[i].hw + extra);
      F.apply(c.bb, c.f, cut);
    }
  };
  return { path, pts, rough, zones, tee, cup, fw, Lh, hazards, bends, bay, shape };
}

function sharpest(path: Sample[]) {
  let best: { i: number; turn: number; k: number } | null = null;
  for (let i = 6; i < path.length - 6; i++) {
    const a = path[i - 6],
      b = path[i + 6];
    const cross = a.dx * b.dy - a.dy * b.dx;
    if (!best || Math.abs(cross) > best.k) best = { i, turn: Math.sign(cross) || 1, k: Math.abs(cross) };
  }
  return best && best.k > 0.25 ? best : null;
}

const GRASS_A = [
  "Maple",
  "Heron",
  "Willow",
  "Clover",
  "Foxglove",
  "Bramble",
  "Thistle",
  "Juniper",
  "Meadow",
  "Badger",
  "Kestrel",
  "Fern",
  "Mossy",
  "Oak",
  "Wren",
  "Lark",
  "Hazel",
  "Sorrel",
  "Pebble",
  "Duck",
];
const GRASS_B = [
  "Bend",
  "Run",
  "Crossing",
  "Hollow",
  "Rise",
  "Dell",
  "Green",
  "Glen",
  "Reach",
  "Turn",
  "Brook",
  "Way",
  "Knoll",
  "Corner",
  "Lane",
  "Links",
];
const ICE_A = [
  "Frost",
  "Glacier",
  "Sleet",
  "Rime",
  "Polar",
  "Tundra",
  "Icicle",
  "Blizzard",
  "Floe",
  "Snowdrift",
  "Permafrost",
  "Hoarfrost",
  "Igloo",
  "Yeti",
  "Penguin",
  "Fjord",
];
const ICE_B = ["Bend", "Run", "Slide", "Shelf", "Pass", "Field", "Drop", "Sheet", "Ridge", "Spill", "Rink", "Trail"];
const CANYON_A = [
  "Mesa",
  "Coyote",
  "Dusty",
  "Rattler",
  "Vulture",
  "Tumbleweed",
  "Saguaro",
  "Copper",
  "Gulch",
  "Sunbaked",
  "Bandit",
  "Roadrunner",
  "Sandstone",
  "Mirage",
  "Scorpion",
  "Cinder",
];
const CANYON_B = ["Bend", "Run", "Drop", "Ledge", "Pass", "Gap", "Rim", "Wash", "Bluff", "Trail", "Canyon", "Steps"];
function nameOf(o: GenOpts, biome: Biome) {
  const A = biome === "ice" ? ICE_A : biome === "canyon" ? CANYON_A : GRASS_A,
    B = biome === "ice" ? ICE_B : biome === "canyon" ? CANYON_B : GRASS_B;
  const k = (mix(o.seed, 99) + o.n * 37) % (A.length * B.length);
  return `${A[k % A.length]} ${B[Math.floor(k / A.length) % B.length]}`;
}

const THEME: Record<Biome, Theme> = { grass: "hills", ice: "ice", canyon: "desert" };
const WALL: Record<Biome, WallStyle> = { grass: "wood", ice: "ice", canyon: "adobe" };

function shift(c: Course, dx: number, dy: number): Course {
  const m = (p: Vec) => v(p.x + dx, p.y + dy);
  const mp = (ps: Vec[]) => ps.map(m);
  return {
    ...c,
    tee: m(c.tee),
    cup: m(c.cup),
    greens: c.greens.map((g) => ({ ...g, poly: mp(g.poly) })),
    zones: c.zones.map((z) =>
      z.kind === "mound" ? { ...z, poly: mp(z.poly), center: m(z.center), ...(z.to ? { to: m(z.to) } : {}) } : { ...z, poly: mp(z.poly) },
    ),
    walls: c.walls.map((w) => ({ ...w, pts: mp(w.pts) })),
    bumpers: c.bumpers.map((b) => ({ ...b, at: m(b.at) })),
    movers: c.movers.map((mv) =>
      mv.kind === "spinner" || mv.kind === "sweeper"
        ? { ...mv, at: m(mv.at) }
        : mv.kind === "slider" || mv.kind === "door"
          ? { ...mv, a: m(mv.a), b: m(mv.b) }
          : { ...mv, hub: m(mv.hub), mouth: [m(mv.mouth[0]), m(mv.mouth[1])] as [Vec, Vec] },
    ),
    ...(c.areas
      ? { areas: c.areas.map((a) => ({ ...a, poly: mp(a.poly), ...(a.fade ? { fade: [m(a.fade[0]), m(a.fade[1])] as [Vec, Vec] } : {}) })) }
      : {}),
    portals: c.portals.map((p) => ({ a: m(p.a), b: m(p.b) })),
    props: c.props.map((p) => ({ ...p, at: m(p.at) })),
    ...(c.gates ? { gates: c.gates.map(([a, b]) => [m(a), m(b)] as [Vec, Vec]) } : {}),
    ...(c.checkpoints ? { checkpoints: mp(c.checkpoints) } : {}),
    boxes: mp(c.boxes),
    mines: mp(c.mines ?? []),
  };
}

function candidate(seed: number, o: GenOpts, kindIndex: number): { c: Course; ramps: boolean; kind: string; thin?: boolean } {
  const rand = randOf(seed);
  const biome = o.terrain === 2 ? rand.pick(BIOMES) : (BIOMES[o.terrain === 3 ? 2 : o.terrain] ?? "grass");
  const ice = biome === "ice";
  const open = o.style === 1 || (o.style === 2 && rand.chance(0.35));
  const pos = o.n % 9;
  const len = Math.max(0, Math.min(1, (pos <= 1 ? 0.15 : pos >= 6 ? 0.7 : 0.45) + rand.R(-0.2, 0.25)));
  const budget = [1, 2, 3][o.hazards] + (rand.chance(0.5) ? 1 : 0) + (len > 0.6 ? 1 : 0);
  if (open) return fairwayHole(rand, o, len, biome, budget + 3);

  const kind = MINI[kindIndex % MINI.length];
  const lay = LAYOUTS[kind](rand, len);
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const p of lay.path) {
    x0 = Math.min(x0, p.x - p.hw);
    y0 = Math.min(y0, p.y - p.hw);
    x1 = Math.max(x1, p.x + p.hw);
    y1 = Math.max(y1, p.y + p.hw);
  }
  const pad = 14;
  const F = new Field(x0 - pad, y0 - pad, Math.ceil((x1 - x0 + pad * 2) / G), Math.ceil((y1 - y0 + pad * 2) / G));
  lay.draw(F);
  const boards = trace(F);
  const tee = lay.path[0],
    cup = lay.path[lay.path.length - 1];
  const onBoard = (p: Vec) => {
    let n = 0;
    for (const g of boards) if (inPoly(p, g)) n++;
    return n % 2 === 1;
  };
  const edgeDist = (p: Vec) => {
    let d = Infinity;
    for (const g of boards)
      for (const [a, b] of edges(g)) {
        const q = closest(p, a, b);
        d = Math.min(d, hyp(p.x - q.x, p.y - q.y));
      }
    return d;
  };
  const b: Build = {
    rand,
    biome,
    ice,
    open: false,
    hazards: o.hazards,
    lay,
    inside: (p, margin = 0) => onBoard(p) && edgeDist(p) > margin + 0.6,
    edge: edgeDist,
    bumpers: [...(lay.bumpers ?? [])],
    walls: [...(lay.walls ?? [])],
    zones: (lay.zones ?? []).map((z) => (z.kind === "water" ? { ...z, kind: PIT[biome] } : z)),
    movers: [],
    mines: [],
    portals: [],
    props: [],
    boxes: [],
    taken: [
      { c: tee, r: 3.2 },
      { c: cup, r: 2.6 },
      ...(lay.bumpers ?? []).map((x) => ({ c: x.at, r: x.r + 0.6 })),
      ...(lay.zones ?? []).flatMap((z) =>
        z.kind === "boost" || z.kind === "ramp" ? [{ c: v(z.poly[0].x + 1.4, z.poly[0].y + 1.4), r: 2.2 }] : [],
      ),
      ...(lay.keep ?? []),
    ],
  };
  let made = 0;
  if (!lay.noObstacles) {
    const menu = lay.menu ?? MENU[biome];
    const used = new Set<string>();
    if (kind === "table") for (let k = 0; k < 6 && !used.has("cluster"); k++) if (OBSTACLES.cluster(b)) used.add("cluster");
    if (rand.chance(TIMED.often)) {
      const kinds = [...TIMED.kinds];
      for (let i = kinds.length - 1; i > 0; i--) {
        const j = Math.floor(rand.r() * (i + 1));
        [kinds[i], kinds[j]] = [kinds[j], kinds[i]];
      }
      const timed = kinds.flatMap((what) => Array.from({ length: TIMED.tries }, () => what)).find((what) => OBSTACLES[what](b));
      if (timed) {
        used.add(timed);
        made++;
      }
    }
    const want = kind === "crown" ? Math.min(1, budget) : budget + (lay.extra ?? 0);
    for (let k = 0; k < 90 && made < want; k++) {
      const what = rand.pick(menu);
      if (what === "mines" && o.hazards < 2) continue;
      if (used.has(what) && what !== "bumper") continue;
      if (OBSTACLES[what](b)) {
        used.add(what);
        made++;
      }
    }
  }
  placeBoxes(b, len);
  const wind = windFor(rand, o.hazards, false);
  const floor = o.hazards === 0 ? 1 : 2;
  const thin = !lay.noObstacles && made + (lay.bumpers?.length ? 1 : 0) + (lay.ramps ? 1 : 0) < floor;
  const course: Course = {
    id: `gen-${seed}`,
    name: nameOf(o, biome),
    course: "Generated",
    theme: THEME[biome],
    ...(ice ? { surface: "packed" as Ground } : {}),
    par: 3,
    w: 0,
    h: 0,
    tee: v(tee.x, tee.y),
    cup: v(cup.x, cup.y),
    off: "oob",
    greens: boards.map((poly) => ({ poly })),
    zones: b.zones,
    walls: b.walls.map((w) => ({ ...w, style: WALL[biome] })),
    blocks: [],
    props: b.props,
    bumpers: b.bumpers,
    movers: b.movers,
    portals: b.portals,
    wells: [],
    lamps: [],
    boxes: b.boxes,
    mines: b.mines,
    ...(wind ? { wind } : {}),
  };
  return { c: framed(clipZones(course)), ramps: !!lay.ramps, kind, thin };
}

const onPatch = (b: Build, p: Vec) =>
  b.zones.some((z) => z.kind !== "boost" && z.kind !== "ramp" && z.kind !== "mound" && z.kind !== "wind" && inPoly(p, z.poly));

function placeBoxes(b: Build, len: number) {
  const want = 1 + (b.rand.chance(0.5) ? 1 : 0) + (len > 0.65 ? 1 : 0);
  for (let k = 0; k < 40 && b.boxes.length < want; k++) {
    const { p } = onPath(b, b.rand.R(0.2, 0.85), b.rand.pick([-0.65, 0.65]));
    if (!free(b, p, 1.4) || onPatch(b, p)) continue;
    b.boxes.push(p);
    take(b, p, 1.4);
  }
}

const BENT = 0.82;
const TOUCH = 1e-6;
function overlaps(a: Vec[], b: Vec[]) {
  for (const poly of [a, b])
    for (const [p, q] of edges(poly)) {
      const nx = q.y - p.y,
        ny = p.x - q.x,
        l = hyp(nx, ny) || 1;
      const span = (pts: Vec[]) => {
        const d = pts.map((r) => (r.x * nx + r.y * ny) / l);
        return [Math.min(...d), Math.max(...d)];
      };
      const [a0, a1] = span(a),
        [b0, b1] = span(b);
      if (Math.min(a1, b1) - Math.max(a0, b0) <= TOUCH) return false;
    }
  return true;
}

export function polySdf(polys: Vec[][], x: number, y: number) {
  let inside = false,
    d = Infinity;
  const p = v(x, y);
  for (const poly of polys) {
    if (inPoly(p, poly)) inside = !inside;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const q = closest(p, poly[j], poly[i]);
      d = Math.min(d, hyp(p.x - q.x, p.y - q.y));
    }
  }
  return inside ? d : -d;
}

function clipZones(c: Course): Course {
  const boards = c.greens.map((g) => g.poly);
  const zones: Zone[] = [];
  for (const z of c.zones) {
    if (z.kind === "boost" || z.kind === "ramp") {
      zones.push(z);
      continue;
    }
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (const q of z.poly) {
      x0 = Math.min(x0, q.x);
      y0 = Math.min(y0, q.y);
      x1 = Math.max(x1, q.x);
      y1 = Math.max(y1, q.y);
    }
    const F = new Field(x0 - 1, y0 - 1, Math.ceil((x1 - x0 + 2) / G) + 1, Math.ceil((y1 - y0 + 2) / G) + 1);
    for (let j = 0; j < F.ny; j++)
      for (let i = 0; i < F.nx; i++) {
        const x = F.x0 + i * G,
          y = F.y0 + j * G;
        F.a[j * F.nx + i] = Math.min(polySdf([z.poly], x, y), polySdf(boards, x, y));
      }
    for (const poly of trace(F, 1.5)) zones.push({ ...z, poly } as Zone);
  }
  return { ...c, zones };
}

export function framed(c: Course): Course {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const g of c.greens)
    for (const p of g.poly) {
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x);
      y1 = Math.max(y1, p.y);
    }
  const m = c.off === "water" ? 6 : 3;
  const out = shift(c, m - x0, m - y0);
  return { ...out, w: x1 - x0 + m * 2, h: y1 - y0 + m * 2 };
}

const MOAT = { green: 6.4, wide: [3, 4.2], neck: 2.3 };
const APPROACH = { often: 0.35, from: [10, 14] };
function fairwayHole(rand: Rand, o: GenOpts, len: number, biome: Biome, budget: number): { c: Course; ramps: boolean; kind: string } {
  const ice = biome === "ice";
  const wet: Ground = PIT[biome];
  const f = fairway(rand, len, o.hazards);
  const { path, pts, tee, cup } = f;
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p.x - p.hw);
    y0 = Math.min(y0, p.y - p.hw);
    x1 = Math.max(x1, p.x + p.hw);
    y1 = Math.max(y1, p.y + p.hw);
  }
  const pad = 22;
  const land = new Field(x0 - pad, y0 - pad, Math.ceil((x1 - x0 + pad * 2) / G), Math.ceil((y1 - y0 + pad * 2) / G));
  f.fw(land, f.rough);
  for (let k = 0; k < 5; k++) {
    const s = path[Math.floor(rand.R(0.15, 0.85) * (path.length - 1))];
    const d = disk(v(s.x + rand.R(-3, 3), s.y + rand.R(-3, 3)), s.hw + f.rough + rand.R(0.5, 4.5));
    land.apply(d.bb, d.f);
  }
  for (const [c, r0] of [
    [tee, 5],
    [cup, 7.5],
  ] as const) {
    const d = disk(c, r0 + rand.R(0, 2));
    land.apply(d.bb, d.f);
  }
  if (f.bay) land.apply(f.bay.bb, f.bay.f, true);
  const island = !f.bay && o.hazards > 0 && rand.chance(0.3);
  const moat = MOAT.green + rand.R(MOAT.wide[0], MOAT.wide[1]);
  const neckFrom = [...path].reverse().find((q) => hyp(q.x - cup.x, q.y - cup.y) > moat + 1.5) ?? tee;
  if (island) {
    const r1 = MOAT.green,
      r2 = moat;
    const neck = capsule(neckFrom, cup, MOAT.neck, MOAT.neck);
    land.apply(
      [cup.x - r2, cup.y - r2, cup.x + r2, cup.y + r2],
      (x, y) => {
        const d = hyp(x - cup.x, y - cup.y);
        return Math.min(d - r1, r2 - d, -neck.f(x, y));
      },
      true,
    );
  }
  const boards = trace(land);
  const fairwayF = new Field(land.x0, land.y0, land.nx, land.ny);
  f.fw(fairwayF, 0);
  const g = disk(cup, rand.R(4, 5.5));
  fairwayF.apply(g.bb, g.f);
  const tb = disk(tee, 2.8);
  fairwayF.apply(tb.bb, tb.f);
  const fairways = trace(fairwayF);
  const inLand = (p: Vec) => {
    let n = 0;
    for (const b of boards) if (inPoly(p, b)) n++;
    return n % 2 === 1;
  };
  const zones: Zone[] = fairways.map((poly) => ({ kind: (ice ? "packed" : "green") as Ground, poly }));
  const taken: { c: Vec; r: number }[] = [
    { c: tee, r: 4 },
    { c: cup, r: 3.4 },
  ];
  const clear = (p: Vec, r: number) => taken.every((t) => hyp(t.c.x - p.x, t.c.y - p.y) > t.r + r);
  const water: Vec[][] = [];
  const sand: Vec[][] = [];
  const bridges: { poly: Vec[]; ends: [Vec, Vec] }[] = [];
  const stacked = (poly: Vec[]) => zones.some((z) => graded(z) && overlaps(z.poly, poly));
  const level = (i0: number, i1: number, reach: number) => {
    const k = Math.ceil(reach + f.rough + BEND_ROOM + path[i0].hw);
    for (let j = Math.max(0, i0 - k); j <= Math.min(path.length - 1, i1 + k); j++)
      if (path[j].dx * path[i0].dx + path[j].dy * path[i0].dy < STRAIGHT) return false;
    return true;
  };
  const overlapsAny = (poly: Vec[], others: Vec[][], margin: number) =>
    others.some((o2) => poly.some((p) => inPoly(p, o2) || o2.some((q) => hyp(q.x - p.x, q.y - p.y) < margin)));
  let made = 0;
  if (island) taken.push({ c: neckFrom, r: 3.5 });
  if (!f.bay && rand.chance(0.45 + 0.15 * o.hazards)) {
    const at = path[Math.floor(rand.R(0.35, 0.6) * (path.length - 1))];
    const nx = -at.dy,
      ny = at.dx,
      half = rand.R(1.6, 2.6);
    const span = 40;
    const ctl = [-1, -0.5, 0, 0.5, 1].map((k, i) => ({
      x: at.x + nx * k * span + at.dx * (i % 2 ? rand.R(-2, 2) : 0),
      y: at.y + ny * k * span + at.dy * (i % 2 ? rand.R(-2, 2) : 0),
      hw: half,
    }));
    const river = new Field(land.x0, land.y0, land.nx, land.ny);
    const rp = curve(ctl, 6);
    for (let i = 1; i < rp.length; i++) {
      const c = capsule(rp[i - 1], rp[i], half, half);
      river.apply(c.bb, c.f);
    }
    for (let k = 0; k < river.a.length; k++) river.a[k] = Math.min(river.a[k], land.a[k] - 0.3);
    const loops = trace(river);
    if (loops.length && clear(at, half + 2) && (!island || hyp(at.x - cup.x, at.y - cup.y) > 18)) {
      water.push(...loops);
      const bw = rand.R(2.2, 3),
        bl = half + 1.6;
      const ang = datan2(at.dy, at.dx);
      const poly = [v(-bl, -bw), v(bl, -bw), v(bl, bw), v(-bl, bw)].map((q) =>
        v(at.x + q.x * dcos(ang) - q.y * dsin(ang), at.y + q.x * dsin(ang) + q.y * dcos(ang)),
      );
      bridges.push({
        poly,
        ends: [v(at.x - at.dx * (bl + 0.6), at.y - at.dy * (bl + 0.6)), v(at.x + at.dx * (bl + 0.6), at.y + at.dy * (bl + 0.6))],
      });
      taken.push({ c: at, r: half + 2 });
      made++;
    }
  }
  const bend = sharpest(path);
  if (bend && o.hazards > 0) {
    const s = path[bend.i];
    const outside = -bend.turn;
    const c = v(s.x - s.dy * outside * (s.hw + rand.R(0.2, 1.4)), s.y + s.dx * outside * (s.hw + rand.R(0.2, 1.4)));
    const poly = blob(c.x, c.y, rand.R(1.8, 2.8), rand.R(1.2, 1.8), Math.floor(rand.R(1, 99)), 0.15, 20);
    if (clear(c, 2.2) && poly.every(inLand)) {
      sand.push(poly);
      taken.push({ c, r: 2.6 });
      made++;
    }
    if (rand.chance(0.6)) {
      const ci = v(s.x - s.dy * -outside * (s.hw + f.rough * 0.6), s.y + s.dx * -outside * (s.hw + f.rough * 0.6));
      const pp = blob(ci.x, ci.y, rand.R(2.5, 4), rand.R(2, 3), Math.floor(rand.R(1, 99)), 0.12, 24);
      if (clear(ci, 3) && !overlapsAny(pp, sand, 1.2) && !inPoly(tee, pp) && !inPoly(cup, pp)) {
        water.push(pp);
        taken.push({ c: ci, r: 3.5 });
        made++;
      }
    }
  }
  for (let g = 0; g < (o.hazards === 0 ? 1 : 2); g++) {
    const end = path[path.length - 1],
      back = path[Math.max(0, path.length - 6)];
    const fx = end.x - back.x,
      fy = end.y - back.y,
      fl = hyp(fx, fy) || 1;
    const side = g === 0 ? rand.pick([-1, 1]) : 0;
    const ang = side ? side * rand.R(0.9, 1.5) : Math.PI + rand.R(-0.4, 0.4);
    const ux = -fx / fl,
      uy = -fy / fl;
    const dx = ux * dcos(ang) - uy * dsin(ang),
      dy = ux * dsin(ang) + uy * dcos(ang);
    const off = rand.R(4.3, 5.4);
    const c = v(end.x + dx * off, end.y + dy * off);
    const poly = blob(c.x, c.y, rand.R(1.3, 2.2), rand.R(1, 1.6), Math.floor(rand.R(1, 99)), 0.15, 20);
    if (!clear(c, 1.8) || overlapsAny(poly, water, 1.2) || !poly.every(inLand)) continue;
    sand.push(poly);
    taken.push({ c, r: 2.1 });
    made++;
  }
  for (let k = 0; k < 12 && made < budget; k++) {
    const what = rand.pick(["pond", "bunker", "bunker", "green-bunker", "pond", "mound", "rise", "valley"]);
    if (what === "pond") {
      const s = path[Math.floor(rand.R(0.2, 0.85) * (path.length - 1))];
      const side = rand.pick([-1, 1]),
        off = s.hw + rand.R(1, 4);
      const c = v(s.x - s.dy * side * off, s.y + s.dx * side * off);
      const rx = rand.R(2.5, 5),
        ry = rand.R(2, 3.5);
      const poly = blob(c.x, c.y, rx, ry, Math.floor(rand.R(1, 99)), 0.12, 24);
      if (!clear(c, Math.max(rx, ry) + 1) || overlapsAny(poly, sand, 1.2)) continue;
      if (inPoly(tee, poly) || inPoly(cup, poly)) continue;
      if (island && hyp(c.x - cup.x, c.y - cup.y) < 16) continue;
      if (ice && rand.chance(0.4)) zones.push({ kind: "ice", poly });
      else water.push(poly);
      taken.push({ c, r: Math.max(rx, ry) });
      made++;
    } else if (what === "bunker" || what === "green-bunker") {
      const s = what === "green-bunker" ? path[path.length - 1] : path[Math.floor(rand.R(0.25, 0.8) * (path.length - 1))];
      const side = rand.pick([-1, 1]),
        off = what === "green-bunker" ? rand.R(4.2, 5.5) : s.hw + rand.R(-0.5, 1.5);
      const ang = rand.R(-0.6, 0.6);
      const c = v(s.x - (s.dy * dcos(ang) + s.dx * dsin(ang)) * side * off, s.y + (s.dx * dcos(ang) - s.dy * dsin(ang)) * side * off);
      const rx = rand.R(1.4, 2.6),
        ry = rand.R(1.1, 1.9);
      const poly = blob(c.x, c.y, rx, ry, Math.floor(rand.R(1, 99)), 0.15, 20);
      if (!clear(c, Math.max(rx, ry) + 0.5) || overlapsAny(poly, water, 1.2) || !poly.every(inLand)) continue;
      sand.push(poly);
      taken.push({ c, r: Math.max(rx, ry) + 0.3 });
      made++;
    } else if (what === "mound") {
      const i = Math.floor(rand.R(0.4, 0.75) * (path.length - 1)),
        s = path[i];
      if (!clear(s, 3)) continue;
      const radius = rand.R(3, 4.5);
      const poly = circle(s.x, s.y, radius, 20);
      if (stacked(poly) || !level(i, i, radius)) continue;
      zones.push({ kind: "mound", poly, center: v(s.x, s.y), radius, strength: rand.R(4, 7) });
      taken.push({ c: s, r: radius - 1 });
      made++;
    } else if (what === "rise") {
      const i = Math.floor(rand.R(0.3, 0.75) * (path.length - 1)),
        s = path[i];
      if (!clear(s, 2) || zones.some((z) => z.kind === "slope")) continue;
      const up = rand.chance(0.5);
      const long = rand.R(6, 10);
      const poly = across(s, s, long, s.hw + f.rough + 1);
      if (stacked(poly) || !level(i, i, long / 2)) continue;
      zones.push({ kind: "slope", poly, dir: up ? v(-s.dx, -s.dy) : v(s.dx, s.dy), strength: rand.R(6, 10) });
      made++;
    } else if (what === "valley") {
      const i0 = Math.floor(rand.R(0.2, 0.5) * (path.length - 1)),
        i1 = Math.min(path.length - 8, i0 + Math.floor(rand.R(10, 18)));
      const a = path[i0],
        z = path[i1];
      if (!z || i1 <= i0 || zones.some((k) => k.kind === "mound")) continue;
      const radius = Math.min(a.hw, z.hw) + 1.5;
      const poly = pill(a, z, radius);
      if (stacked(poly) || !level(i0, i1, radius)) continue;
      zones.push({ kind: "mound", poly, center: v(a.x, a.y), to: v(z.x, z.y), radius, strength: -rand.R(4, 7) });
      made++;
    }
  }
  zones.push(...sand.map((poly) => ({ kind: (ice ? "snow" : "sand") as Ground, poly })));
  zones.push(...water.map((poly) => ({ kind: wet, poly })));
  zones.push(...bridges.map((br) => ({ kind: "bridge" as Ground, poly: br.poly })));
  const dry = (p: Vec) => inLand(p) && !water.some((w) => inPoly(p, w)) && !sand.some((w) => inPoly(p, w));
  const props: Prop[] = [];
  for (let k = 0; k < 60 && props.length < 4 + Math.round(len * 4) + o.hazards; k++) {
    const s = path[Math.floor(rand.R(0.1, 0.92) * (path.length - 1))];
    const side = rand.pick([-1, 1]),
      off = rand.chance(0.15) ? s.hw - rand.R(0.2, 1) : s.hw + rand.R(0.8, f.rough);
    const r = rand.R(0.6, 1.2);
    const p = v(s.x - s.dy * side * off, s.y + s.dx * side * off);
    if (
      !clear(p, r + 1.1) ||
      !dry(p) ||
      ![0, 1, 2, 3].every((q) => dry(v(p.x + (q < 2 ? (q ? 2 : -2) : 0), p.y + (q > 1 ? (q > 2 ? 2 : -2) : 0))))
    )
      continue;
    props.push(scenery(rand, biome, p, r));
    taken.push({ c: p, r: r + 0.6 });
  }
  const walls: Wall[] = [];
  if (bend && rand.chance(0.7)) {
    const s = path[bend.i];
    const out = -bend.turn,
      d = s.hw + rand.R(1.4, 2.6),
      half = rand.R(3, 5);
    const m = v(s.x - s.dy * out * d, s.y + s.dx * out * d);
    const a = v(m.x - s.dx * half, m.y - s.dy * half),
      z = v(m.x + s.dx * half, m.y + s.dy * half);
    if ([a, m, z].every(dry) && beads(a, z).every((q) => clear(q, 1.4))) {
      walls.push({ pts: [a, z], w: 0.6, h: 0.6, style: WALL[biome] });
      for (const q of beads(a, z)) taken.push({ c: q, r: 1.4 });
    }
  }
  for (let k = 0; k < 8 && walls.length < 1 + Math.min(1, o.hazards); k++) {
    const s = path[Math.floor(rand.R(0.25, 0.8) * (path.length - 1))];
    const side = rand.pick([-1, 1]),
      reach = s.hw * rand.R(0.9, 1.3);
    const a = v(s.x - s.dy * side * (s.hw + f.rough * 0.7), s.y + s.dx * side * (s.hw + f.rough * 0.7)),
      z = v(s.x - s.dy * side * (s.hw - reach), s.y + s.dx * side * (s.hw - reach));
    const m = v((a.x + z.x) / 2, (a.y + z.y) / 2);
    if (![a, m, z].every(dry) || !beads(a, z).every((q) => clear(q, 1.4))) continue;
    walls.push({ pts: [a, z], w: 0.6, h: 0.6, style: WALL[biome] });
    for (const q of beads(a, z)) taken.push({ c: q, r: 1.6 });
  }
  const movers: Mover[] = [];
  if (o.hazards > 0 && rand.chance(APPROACH.often)) {
    const s = path[Math.max(0, path.length - 1 - Math.round(rand.R(APPROACH.from[0], APPROACH.from[1])))];
    const reach = s.hw - 0.8;
    const a = v(s.x + s.dy * reach, s.y - s.dx * reach),
      z = v(s.x - s.dy * reach, s.y + s.dx * reach);
    if (clear(s, 2) && [a, s, z].every(dry)) {
      movers.push({
        kind: "slider",
        a,
        b: z,
        size: v(Math.abs(s.dx) > 0.5 ? 1.6 : 1.4, Math.abs(s.dx) > 0.5 ? 1.4 : 1.6),
        period: rand.R(3, 4.5),
        phase: rand.r(),
      });
      for (const q of beads(a, z)) taken.push({ c: q, r: 1.6 });
    }
  }
  const boxes: Vec[] = [];
  for (let k = 0; k < 30 && boxes.length < 1 + (rand.chance(0.6) ? 1 : 0) + (len > 0.6 ? 1 : 0); k++) {
    const s = path[Math.floor(rand.R(0.2, 0.85) * (path.length - 1))];
    const side = rand.pick([-1, 1]),
      off = s.hw + rand.R(0.5, f.rough - 1);
    const p = v(s.x - s.dy * side * off, s.y + s.dx * side * off);
    if (!clear(p, 1.5) || !inLand(p) || water.some((w) => inPoly(p, w)) || sand.some((w) => inPoly(p, w))) continue;
    boxes.push(p);
    taken.push({ c: p, r: 1.5 });
  }
  const off: Ground = biome !== "canyon" && rand.chance(0.65) ? "water" : "oob";
  const wind = windFor(rand, o.hazards, true);
  const course: Course = {
    id: `gen-${o.seed}-${o.n}`,
    name: nameOf(o, biome),
    course: "Generated",
    theme: THEME[biome],
    surface: ice ? "snow" : "rough",
    par: 4,
    w: 0,
    h: 0,
    tee: v(tee.x, tee.y),
    cup: v(cup.x, cup.y),
    off,
    greens: boards.map((poly) => ({ poly, rim: false })),
    zones,
    walls,
    blocks: [],
    props,
    bumpers: [],
    movers,
    portals: [],
    wells: [],
    lamps: [],
    boxes,
    mines: [],
    ...(wind ? { wind } : {}),
  };
  return { c: framed(clipZones(course)), ramps: false, kind: `fairway-${island ? "island" : f.shape}` };
}

const playable = (g: Ground) => !HAZARDS.includes(g);
function survey(c: Course, w: World) {
  const ground = (p: Vec) => groundAt(w, p);
  const onBoard = (p: Vec) => {
    let n = 0;
    for (const g of c.greens) if (inPoly(p, g.poly)) n++;
    return n % 2 === 1;
  };
  const wallDist = (p: Vec) => {
    let d = Infinity;
    for (const s of w.segs) {
      if (s.h > 50) continue;
      const q = closest(p, s.a, s.b);
      d = Math.min(d, hyp(p.x - q.x, p.y - q.y) - s.r);
    }
    return d;
  };
  const holdsBox = (p: Vec) => {
    const g = ground(p);
    if (!onBoard(p) || !playable(g) || g === "sand" || ((g === "snow" || g === "ice") && c.surface !== "snow")) return false;
    return wallDist(p) >= BOX_FROM_WALL;
  };
  return { ground, onBoard, wallDist, holdsBox };
}

const BOX_FROM_WALL = 1;
const ROW_GAP = [2, 1.7];
const ROWS_APART = 5;
const ROWS_ACROSS = 10;
const MOST_ROWS = 4;
const ROLLS = [
  { shortest: 6, from: 0.2, to: 0.85 },
  { shortest: 2.5, from: 0.05, to: 0.95 },
];
const far = (p: Vec, others: Vec[], d: number) => others.every((q) => hyp(p.x - q.x, p.y - q.y) >= d);

function shakyRound(c: Course, w: World, hands: number, onShot?: (shot: Shot) => void) {
  const r = rng(hands * 7919 + c.tee.x * 13);
  const open = c.surface === "rough" || c.surface === "snow";
  const start = rng(hands * 104729 + c.cup.y * 17)() * TIMING.start;
  return playHole(c, w, {
    limit: 9,
    shaky: () => r() * 2 - 1,
    angles: open ? 16 : 24,
    powers: [0.14, 0.24, 0.36, 0.5, 0.66, 0.84, 1],
    onShot,
    timing: { start, waits: TIMING.waits },
  });
}

export function botLine(c: Course): Vec[][] {
  const w = compile(c);
  const shots: Shot[] = [];
  shakyRound(c, w, 1, (shot) => shots.push(shot));
  return shots.map((shot) => trailOf(w, shot));
}

function boxesOnLine(c: Course, shots: Shot[]): Vec[] {
  const w = compile(c);
  const lines = shots.map((shot) => trailOf(w, shot));
  const { holdsBox } = survey(c, w);
  const pads = c.zones.filter((z) => z.kind === "boost" || z.kind === "ramp");
  const keepOff = [
    ...[c.tee, ...(c.tees ?? [])].map((at) => ({ at, r: 3.5 })),
    { at: c.cup, r: 2.6 },
    ...c.bumpers.map((b) => ({ at: b.at, r: b.r + 1.3 })),
    ...c.props.filter((pr) => pr.solid).map((pr) => ({ at: pr.at, r: pr.r + 1.3 })),
    ...(c.mines ?? []).map((at) => ({ at, r: 1.9 })),
    ...c.movers.map((m) =>
      m.kind === "spinner" || m.kind === "sweeper"
        ? { at: m.at, r: m.L + 1.2 }
        : m.kind === "windmill"
          ? { at: m.hub, r: m.L + 1.2 }
          : { ...reachOf(m), r: reachOf(m).r + 1 },
    ),
  ];
  const fits = (p: Vec) =>
    holdsBox(p) && keepOff.every((k) => hyp(p.x - k.at.x, p.y - k.at.y) >= k.r) && !pads.some((z) => inPoly(p, z.poly));
  const apart = Math.max(ROWS_APART, (c.w + c.h) / ROWS_ACROSS);
  const out: Vec[] = [];
  let rows = 0;
  for (const [lone, roll] of [false, true].flatMap((alone) => ROLLS.map((r) => [alone, r] as const))) {
    if (rows > 0) break;
    for (const line of lines) {
      if (rows >= MOST_ROWS || line.length < 3) continue;
      const run = [0];
      for (let i = 1; i < line.length; i++) run.push(run[i - 1] + hyp(line[i].x - line[i - 1].x, line[i].y - line[i - 1].y));
      const total = run[run.length - 1];
      if (total < roll.shortest) continue;
      const order = line
        .map((_, i) => i)
        .filter((i) => i > 0 && i < line.length - 1 && run[i] > total * roll.from && run[i] < total * roll.to)
        .sort((i, j) => Math.abs(run[i] / total - 0.5) - Math.abs(run[j] / total - 0.5) || i - j);
      const rowAt = (i: number) => {
        const dx = line[i + 1].x - line[i - 1].x,
          dy = line[i + 1].y - line[i - 1].y,
          d = hyp(dx, dy) || 1;
        const sides = [-1, 1].flatMap((side) => {
          const spot = ROW_GAP.map((gap) => v(line[i].x - (dy / d) * gap * side, line[i].y + (dx / d) * gap * side)).find(fits);
          return spot ? [spot] : [];
        });
        return [line[i], ...sides];
      };
      const open = order.filter((i) => fits(line[i]) && far(line[i], out, apart)).map(rowAt);
      const row = open.find((r) => lone || r.length > 1);
      if (!row) continue;
      out.push(...row);
      rows++;
    }
  }
  for (const p of c.boxes) if (far(p, out, 3)) out.push(p);
  return out;
}

export function problems(c: Course, ramps = false): string | null {
  const w = compile(c);
  const land = survey(c, w);
  const { ground, onBoard, wallDist } = land;
  if (!onBoard(c.tee) || !playable(ground(c.tee))) return "tee off the board";
  if (!onBoard(c.cup) || !playable(ground(c.cup))) return "cup off the board";
  if (["sand", "snow", "ice", "water"].includes(ground(c.cup))) return "cup in a hazard";
  if (ground(c.tee) === "sand" || (ground(c.tee) === "snow" && c.surface !== "snow")) return "tee in the sand";
  for (const t of [c.tee, ...(c.tees ?? [])]) if (wallDist(t) < 0.9) return "tee against a wall";
  const sands = c.zones.filter((z) => z.kind === "sand" || z.kind === "snow");
  const waters = c.zones.filter((z) => z.kind === "water" || z.kind === "void");
  for (const s of sands) for (const p of s.poly) if (waters.some((wz) => inPoly(p, wz.poly))) return "sand in the water";
  for (const wz of waters) for (const p of wz.poly) if (sands.some((s) => inPoly(p, s.poly))) return "water in the sand";
  for (const sz of sands) for (const wz of waters) if (edgesCross(sz.poly, wz.poly)) return "sand across the water";
  for (const z of c.zones)
    if (z.kind === "bridge") {
      const [a, b, cc, d] = z.poly;
      const ends = [v((a.x + d.x) / 2, (a.y + d.y) / 2), v((b.x + cc.x) / 2, (b.y + cc.y) / 2)];
      const out = (p: Vec, q: Vec) => v(p.x + (p.x - q.x) * 0.15, p.y + (p.y - q.y) * 0.15);
      if (!playable(ground(out(ends[0], ends[1]))) || !playable(ground(out(ends[1], ends[0])))) return "bridge to nowhere";
    }
  for (const b of c.bumpers) {
    if (!onBoard(b.at) || !playable(ground(b.at))) return "bumper off the board";
    const gap = wallDist(b.at) - b.r;
    if (gap > 0.15 && gap < 1.15) return "a ball could wedge by a bumper";
    for (const o of c.bumpers) {
      if (o === b) continue;
      const g2 = hyp(o.at.x - b.at.x, o.at.y - b.at.y) - o.r - b.r;
      if (g2 > 0.05 && g2 < 0.95) return "a ball could wedge between bumpers";
    }
  }
  for (const pr of c.props) {
    if (!pr.solid) continue;
    if (!onBoard(pr.at) || !playable(ground(pr.at))) return "scenery off the board";
    if (wallDist(pr.at) - pr.r < 1.15) return "a rock against a wall";
    for (const o of [...c.props.filter((x) => x.solid && x !== pr), ...c.bumpers]) {
      const g2 = hyp(o.at.x - pr.at.x, o.at.y - pr.at.y) - o.r - pr.r;
      if (g2 > 0.05 && g2 < 0.95) return "a ball could wedge between rocks";
    }
  }
  for (const m of c.mines ?? []) if (!onBoard(m) || !playable(ground(m)) || ground(m) === "ice") return "mine off the board, or on ice";
  for (const b of c.boxes) if (ground(b) === "ice" && c.surface !== "snow") return "box on the ice";
  for (const b of c.boxes) {
    const g = ground(b);
    if (!onBoard(b) || !playable(g) || g === "sand" || (g === "snow" && c.surface !== "snow")) return "box in a hazard";
    if (wallDist(b) < 1) return "box against a wall";
  }
  const why = moverTrouble(c, w, wallDist) ?? slopeTrouble(c, w, land);
  if (why) return why;
  if ((c.tees?.length ?? 0) < 3) return "no room on the tee";
  if (!ramps) {
    if (!reachable(c, w, c.tee.x, c.tee.y)) return "no way round on the ground";
  }
  return null;
}

const solids = (c: Course) => [...c.bumpers, ...c.props.filter((p) => p.solid)];
function reachOf(m: Mover): { at: Vec; r: number } {
  if (m.kind === "spinner" || m.kind === "sweeper") return { at: m.at, r: m.L + m.w / 2 };
  if (m.kind === "windmill") return { at: m.hub, r: hyp(m.mouth[1].x - m.mouth[0].x, m.mouth[1].y - m.mouth[0].y) / 2 + 0.5 };
  const half = hyp(m.b.x - m.a.x, m.b.y - m.a.y) / 2;
  return { at: v((m.a.x + m.b.x) / 2, (m.a.y + m.b.y) / 2), r: half + (m.kind === "slider" ? hyp(m.size.x, m.size.y) / 2 : 0) };
}

const FINE = 0.1;
function crateEdges(m: Mover): Vec[] {
  if (m.kind !== "slider") return [];
  return [m.a, m.b].flatMap((end) => {
    const box = sliderRect(end, m.size);
    return [...box, ...box.map((p, i) => v((p.x + box[(i + 1) % 4].x) / 2, (p.y + box[(i + 1) % 4].y) / 2))];
  });
}

function moverTrouble(c: Course, w: World, wallDist: (p: Vec) => number): string | null {
  for (const m of c.movers) {
    if (m.kind === "spinner") {
      if (wallDist(m.at) - m.L - m.w / 2 < SWEEP.gap) return "spinner hits the wall";
      if (solids(c).some((o) => hyp(o.at.x - m.at.x, o.at.y - m.at.y) - o.r - m.L - m.w / 2 < SWEEP.gap)) return "spinner hits a bumper";
    }
    if (m.kind === "slider") {
      const near = (p: Vec, r: number) => sliderGap(p, m) - r < SWEEP.gap;
      if (w.segs.some((s) => s.h <= 50 && beads(s.a, s.b, FINE).some((p) => near(p, s.r)))) return "a crate pins a ball against the wall";
      if (solids(c).some((o) => near(o.at, o.r))) return "a crate pins a ball against a bumper";
    }
    if (m.kind === "sweeper") {
      const sweep = swept(m.at, m.dir, m.L, m.arc);
      if (sweep.some((q) => wallDist(q) - m.w / 2 < SWEEP.gap)) return "sweeper hits the wall";
      if (sweep.some((q) => solids(c).some((o) => hyp(o.at.x - q.x, o.at.y - q.y) - o.r - m.w / 2 < SWEEP.gap)))
        return "sweeper hits a bumper";
    }
  }
  const reach = c.movers.map(reachOf);
  for (let i = 0; i < reach.length; i++)
    for (let j = i + 1; j < reach.length; j++)
      if (hyp(reach[i].at.x - reach[j].at.x, reach[i].at.y - reach[j].at.y) < reach[i].r + reach[j].r + 0.5)
        return "movers in each other's way";
  return null;
}

const bowl = (z: Zone) => z.kind === "mound" && z.strength < 0 && !z.to;
function polyDist(p: Vec, poly: Vec[]) {
  if (inPoly(p, poly)) return 0;
  let d = Infinity;
  for (const [a, b] of edges(poly)) {
    const q = closest(p, a, b);
    d = Math.min(d, hyp(p.x - q.x, p.y - q.y));
  }
  return d;
}
const BEND = { window: 3, step: 0.25, far: 20, wall: 0.25 };
function slopeTrouble(c: Course, w: World, { ground, onBoard, wallDist }: ReturnType<typeof survey>): string | null {
  const grades = c.zones.filter(graded);
  for (let i = 0; i < grades.length; i++)
    for (let j = i + 1; j < grades.length; j++) if (overlaps(grades[i].poly, grades[j].poly)) return "slopes stacked on each other";
  const lips = grades.filter((z) => !bowl(z));
  if (!lips.length) return null;
  const path = walkToCup(c, distanceField(c, w));
  const unit = (x: number, y: number) => {
    const d = hyp(x, y) || 1;
    return v(x / d, y / d);
  };
  const rimAlong = (p: Vec, d: Vec) => {
    for (let t = BEND.step; t < BEND.far; t += BEND.step) {
      const q = v(p.x + d.x * t, p.y + d.y * t);
      if (!onBoard(q) || !playable(ground(q)) || wallDist(q) < BEND.wall) return q;
    }
    return null;
  };
  const W = BEND.window;
  for (let i = W; i + W < path.length; i++) {
    const p = path[i];
    const din = unit(p.x - path[i - W].x, p.y - path[i - W].y),
      dout = unit(path[i + W].x - p.x, path[i + W].y - p.y);
    if (din.x * dout.x + din.y * dout.y > BENT) continue;
    for (const d of [din, unit(din.x - dout.x, din.y - dout.y), v(-dout.x, -dout.y)]) {
      const rim = rimAlong(p, d);
      if (rim && lips.some((z) => polyDist(rim, z.poly) < BEND_ROOM)) return "a slope on the outside of a bend";
    }
  }
  return null;
}

function edgesCross(a: Vec[], b: Vec[]) {
  const side = (p: Vec, q: Vec, r: Vec) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  for (const [p1, p2] of edges(a))
    for (const [q1, q2] of edges(b)) {
      const d1 = side(q1, q2, p1),
        d2 = side(q1, q2, p2),
        d3 = side(p1, p2, q1),
        d4 = side(p1, p2, q2);
      if (d1 * d2 < 0 && d3 * d4 < 0) return true;
    }
  return false;
}

function judge(c: Course): { par: number; shots: Shot[] } | string {
  const w = compile(c);
  const runs: number[] = [];
  const shots: Shot[] = [];
  for (const sd of [1, 2, 3, 4]) {
    const n = shakyRound(c, w, sd, sd === 1 ? (shot) => shots.push(shot) : undefined);
    if (n === null && sd < 4) return "the bot couldn't sink it";
    runs.push(n ?? 11);
  }
  const avg = runs.reduce((a, b) => a + b, 0) / runs.length;
  if (avg < 1.34) return "too easy";
  const fair = c.surface === "rough" || c.surface === "snow";
  const length = distanceField(c, w)(c.tee.x, c.tee.y);
  const most = fair ? Math.ceil(length / 45) + 3 : Math.ceil(length / 9) + 1;
  if (avg > most + 1.5) return "a slog";
  return { par: Math.max(2, Math.min(fair ? 7 : 6, most, Math.round(avg))), shots };
}

const idOf = (o: GenOpts) => `gen-${o.seed}-${o.n}-t${o.terrain}s${o.style}h${o.hazards}`;
export function generateHole(o: GenOpts, debug?: (msg: string) => void): Course {
  const order = [...MINI];
  const sr = randOf(mix(o.seed, 77));
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(sr.r() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  for (let attempt = 0; attempt < 14; attempt++) {
    const seed = mix(o.seed, o.n, attempt);
    const kindIndex = MINI.indexOf(order[(o.n + Math.floor(attempt / 3)) % order.length]);
    const { c: raw, ramps, kind, thin } = candidate(seed, o, kindIndex);
    if (thin) {
      debug?.(`${kind} ${raw.name}: too empty`);
      continue;
    }
    const c = withTees({ ...raw, id: `${idOf(o)}-${attempt}` });
    const why = problems(c, ramps);
    if (why) {
      debug?.(`${kind} ${c.name}: ${why}`);
      continue;
    }
    const judged = judge(c);
    if (typeof judged === "string") {
      debug?.(`${kind} ${c.name}: ${judged}`);
      continue;
    }
    debug?.(`kept ${kind} on attempt ${attempt + 1}`);
    return { ...c, par: judged.par, id: idOf(o), boxes: boxesOnLine(c, judged.shots) };
  }
  return fallback(o);
}

function fallback(o: GenOpts): Course {
  const ice = o.terrain === 1;
  const c: Course = {
    id: idOf(o),
    name: ice ? "Plain Sailing" : o.terrain === 3 ? "Dry Run" : "Easy Does It",
    course: "Generated",
    theme: THEME[ice ? "ice" : o.terrain === 3 ? "canyon" : "grass"],
    ...(ice ? { surface: "packed" as Ground } : {}),
    par: 2,
    w: 22,
    h: 38,
    tee: v(11, 31),
    cup: v(11, 7),
    off: "oob",
    greens: [{ poly: rect(7, 3, 8, 32) }],
    zones: [],
    walls: [],
    blocks: [],
    props: [],
    bumpers: [{ at: v(12.5, 19), r: 1, kick: 5 }],
    movers: [],
    portals: [],
    wells: [],
    lamps: [],
    boxes: [v(9, 13)],
    mines: [],
  };
  return withTees(c);
}
