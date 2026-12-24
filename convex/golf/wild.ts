import type { Ground, Power, Vec } from "./engine";
import { dcos, dsin, DTWO_PI, hyp } from "./dmath";

export type Platform =
  | { kind: "ferry"; a: Vec; b: Vec; dir: Vec; hl: number; hw: number; period: number; wait: number; phase?: number }
  | { kind: "raft"; a: Vec; b: Vec; dir: Vec; hl: number; hw: number; speed: number; n: number; phase?: number }
  | { kind: "disc"; at: Vec; r: number; omega: number }
  | { kind: "sheep"; a: Vec; b: Vec; r: number; period: number; wait: number; phase?: number };
export type LegKind = "roll" | "ride" | "cannon" | "portal";
export type Leg = { kind: LegKind; from: Vec; to: Vec; piece?: string };
export type Skin = "car" | "bus" | "walker" | "piston" | "sheep" | "barrel" | "packet" | "ghost";
export type Traffic = {
  skin: Skin;
  a: Vec;
  b: Vec;
  r: number;
  half: number;
  bounce: number;
  n: number;
  phase?: number;
  run: { loop: number } | { shuttle: number };
};
export type Tide = { poly: Vec[]; ground: Ground; period: number; high: number; phase?: number };
export type Cannon = { at: Vec; r: number; dir: Vec; speed: number; lift: number };
export type Planet = { at: Vec; r: number; core: number; pull: number };
export type Sign = { spot: Vec; item: Power; dir: Vec };
export type Puff = { x: number; y: number; r: number };
export type Decor = {
  kind: "house" | "tree" | "rock" | "lily" | "star" | "crater" | "rack" | "cone" | "shroom";
  at: Vec;
  r: number;
  h: number;
  seed: number;
  poly?: Vec[];
};
export type Wild = {
  platforms: Platform[];
  traffic: Traffic[];
  tides: Tide[];
  cannons: Cannon[];
  planets: Planet[];
  signs?: Sign[];
  decor?: Decor[];
  scale?: number;
  stock?: Record<string, Power>;
  fog?: Puff[][];
  kegs?: Vec[];
  surge?: Vec[][];
  foot?: Vec;
  light?: boolean;
  float?: number;
  table?: boolean;
  trace?: boolean;
};
export type Light = { slow: boolean; tau: number; from: number; flip: number };
export type Live = {
  felled: boolean[];
  broken: boolean[];
  wrecked: boolean[];
  kegs: number[];
  fog: number[];
  scout: (string | null)[];
  own: (string | null)[];
  trails: { by: string; pts: Vec[]; done?: boolean }[];
  due: { x: number; y: number; r: number; not?: string }[];
  light?: Light;
  surge?: { shots: number; at: number };
  foot?: { a: Vec; b: Vec; from: number; not?: string };
};
export const KEG = { whole: -1, gone: -2, fuse: 1, r: 0.55, blast: 3, hit: 6 };
export const LIGHT = { amber: 2.5, crawl: 0.3 };
export const SURGE = { glow: 1.5, up: 5, most: 5 };
export const FOOT = { pace: 6, reach: 1.4, hears: 0.35, far: 12 };
export type Ride = { i: number; j: number; x: number; y: number; until?: number };

const frac = (u: number) => u - Math.floor(u);

export const roadClock = (live: Live | undefined, t: number) => {
  const l = live?.light;
  if (!l) return t;
  const pace = (slow: boolean) => (slow ? LIGHT.crawl : 1);
  if (l.flip < 0 || t <= l.flip) return l.tau + (t - l.from) * pace(l.slow);
  return l.tau + (l.flip - l.from) * pace(l.slow) + (t - l.flip) * pace(!l.slow);
};
export const roadPace = (live: Live | undefined, t: number) => {
  const l = live?.light;
  return l && l.slow !== (l.flip >= 0 && t > l.flip) ? LIGHT.crawl : 1;
};
export const surging = (live: Live | undefined, t: number) =>
  !!live?.surge && live.surge.at >= 0 && t >= live.surge.at + SURGE.glow && t < live.surge.at + SURGE.glow + SURGE.up;
export function footAt(live: Live, t: number): Vec | null {
  const k = live.foot;
  if (!k) return null;
  const L = hyp(k.b.x - k.a.x, k.b.y - k.a.y);
  const u = L ? Math.min(1, Math.max(0, ((t - k.from) * FOOT.pace) / L)) : 1;
  return { x: k.a.x + (k.b.x - k.a.x) * u, y: k.a.y + (k.b.y - k.a.y) * u };
}
export const footWalks = (live: Live, t: number) =>
  !!live.foot && (t - live.foot.from) * FOOT.pace < hyp(live.foot.b.x - live.foot.a.x, live.foot.b.y - live.foot.a.y);

type Deck = { at: Vec; vel: Vec };
export function deckOf(p: Platform, j: number, t: number): Deck {
  if (p.kind === "disc") return { at: p.at, vel: { x: 0, y: 0 } };
  const dx = p.b.x - p.a.x,
    dy = p.b.y - p.a.y;
  if (p.kind === "raft") {
    const L = hyp(dx, dy) || 1;
    const u = frac((t * p.speed) / L + (p.phase ?? 0) + j / p.n);
    return { at: { x: p.a.x + dx * u, y: p.a.y + dy * u }, vel: { x: (dx / L) * p.speed, y: (dy / L) * p.speed } };
  }
  const f = frac(t / p.period + (p.phase ?? 0));
  const back = f >= 0.5;
  const h = back ? f - 0.5 : f;
  const moves = 0.5 - p.wait;
  const u = h < p.wait ? 0 : (h - p.wait) / moves;
  const k = (1 - dcos(u * Math.PI)) / 2;
  const speed = h < p.wait ? 0 : ((dsin(u * Math.PI) * Math.PI) / 2 / (moves * p.period)) * (back ? -1 : 1);
  const at = back ? 1 - k : k;
  return { at: { x: p.a.x + dx * at, y: p.a.y + dy * at }, vel: { x: dx * speed, y: dy * speed } };
}

export const copies = (p: Platform) => (p.kind === "raft" ? p.n : 1);

export function deckUnder(w: Wild, q: Vec, t: number): (Ride & { vel: Vec }) | null {
  for (let i = 0; i < w.platforms.length; i++) {
    const p = w.platforms[i];
    if (p.kind === "sheep") continue;
    if (p.kind === "disc") {
      const dx = q.x - p.at.x,
        dy = q.y - p.at.y;
      if (hyp(dx, dy) > p.r) continue;
      const cs = dcos(p.omega * t),
        sn = dsin(p.omega * t);
      return { i, j: 0, x: dx * cs + dy * sn, y: dy * cs - dx * sn, vel: { x: -p.omega * dy, y: p.omega * dx } };
    }
    for (let j = 0; j < copies(p); j++) {
      const d = deckOf(p, j, t);
      const dx = q.x - d.at.x,
        dy = q.y - d.at.y;
      if (Math.abs(dx * p.dir.x + dy * p.dir.y) > p.hl || Math.abs(dy * p.dir.x - dx * p.dir.y) > p.hw) continue;
      if (p.kind === "ferry") return { i, j, x: dx, y: dy, vel: d.vel };
      const L = hyp(p.b.x - p.a.x, p.b.y - p.a.y) || 1;
      const u = frac((t * p.speed) / L + (p.phase ?? 0) + j / p.n);
      return { i, j, x: dx, y: dy, vel: d.vel, until: t + ((1 - u) * L) / p.speed };
    }
  }
  return null;
}

export function carried(w: Wild, ride: Ride, t: number): Vec {
  const p = w.platforms[ride.i];
  if (p.kind === "disc") {
    const cs = dcos(p.omega * t),
      sn = dsin(p.omega * t);
    return { x: p.at.x + ride.x * cs - ride.y * sn, y: p.at.y + ride.x * sn + ride.y * cs };
  }
  const { at } = deckOf(p, ride.j, t);
  return { x: at.x + ride.x, y: at.y + ride.y };
}

const TIDE = { turn: 0.12, deep: 0.85 };
export function tideLevel(td: Tide, t: number) {
  const f = frac(t / td.period + (td.phase ?? 0));
  const up = Math.min(TIDE.turn, td.high / 2);
  if (f < up) return f / up;
  if (f < td.high) return 1;
  if (f < td.high + up) return 1 - (f - td.high) / up;
  return 0;
}
export const drowns = (td: Tide, t: number) => tideLevel(td, t) >= TIDE.deep;

export function roadUser(tr: Traffic, j: number, t: number) {
  const dx = tr.b.x - tr.a.x,
    dy = tr.b.y - tr.a.y,
    L = hyp(dx, dy) || 1;
  const ux = dx / L,
    uy = dy / L;
  let along: number, speed: number;
  if ("loop" in tr.run) {
    speed = tr.run.loop;
    along = frac((t * speed) / L + (tr.phase ?? 0) + j / tr.n) * L;
  } else {
    const ph = (t / tr.run.shuttle + (tr.phase ?? 0) + j / tr.n) * DTWO_PI;
    along = ((1 - dcos(ph)) / 2) * L;
    speed = ((dsin(ph) / 2) * L * DTWO_PI) / tr.run.shuttle;
  }
  const at = { x: tr.a.x + ux * along, y: tr.a.y + uy * along };
  return {
    at,
    tail: { x: at.x - ux * tr.half, y: at.y - uy * tr.half },
    nose: { x: at.x + ux * tr.half, y: at.y + uy * tr.half },
    vel: { x: ux * speed, y: uy * speed },
    speed,
  };
}
export const topSpeed = (tr: Traffic) =>
  "loop" in tr.run ? tr.run.loop : (hyp(tr.b.x - tr.a.x, tr.b.y - tr.a.y) * DTWO_PI) / 2 / tr.run.shuttle;
export function lane(tr: Traffic): [Vec, Vec] {
  const dx = tr.b.x - tr.a.x,
    dy = tr.b.y - tr.a.y,
    L = hyp(dx, dy) || 1;
  const ex = (dx / L) * tr.half,
    ey = (dy / L) * tr.half;
  return [
    { x: tr.a.x - ex, y: tr.a.y - ey },
    { x: tr.b.x + ex, y: tr.b.y + ey },
  ];
}
