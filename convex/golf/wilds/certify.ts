import {
  BALL_R,
  calm,
  compile,
  CUP_R,
  DECEL,
  DOOR,
  DT,
  groundAt,
  HAZARDS,
  inPoly,
  DEEP_CHILL,
  MAX_SPEED,
  maxSpeed,
  SLIMED,
  poseOf,
  v,
  WINDMILL_R,
  type Course,
  type Ground,
  type Mover,
  type Vec,
  type World,
} from "../engine";
import { datan2, dcos, dsin, hyp } from "../dmath";
import { advance, applyCmd, KIT, newWorld, TPS, type Ball, type WorldState } from "../world";
import { carried, deckUnder, drowns, KEG, lane, roadClock, roadUser, type Live, type Tide, type Traffic, type Wild } from "../wild";
import { RHO, seg, segGap } from "./board";
import type { Leg } from "../wild";

const LATTICE = 0.15;
const TOP = MAX_SPEED * 0.92;
const LOOK = 45 * TPS;
const EVERY = 8;
const STEP = 12;
const maxSpeedOf = (b: Ball) => maxSpeed(b) * (b.slimed ? SLIMED : 1) * (b.chill ? DEEP_CHILL : 1);
const AROUND = Array.from({ length: 12 }, (_, i) => v(dcos((i * Math.PI) / 6), dsin((i * Math.PI) / 6)));
const LEVEL = new Set(["slope", "mound", "boost", "ramp", "conveyor", "wind"]);

export type Struck = { tick: number; a: number; p: number };
export type Proof = {
  shots: Struck[];
  rests: Vec[];
  open: number[];
  ticks: number;
};

const bare = (g: Ground) => HAZARDS.includes(g) || g === "poison" || g === "powder";
const TAME: Wild = { platforms: [], traffic: [], tides: [], cannons: [], planets: [] };
const wildOf = (c: Course): Wild => c.wild ?? TAME;

function solidGap(w: World, a: Vec, b: Vec) {
  let gap = Infinity;
  for (const s of w.segs) gap = Math.min(gap, segGap(a, b, s.a, s.b) - s.r);
  for (const k of w.course.bumpers) gap = Math.min(gap, seg(k.at, a, b) - k.r);
  for (const k of w.course.props) if (k.solid) gap = Math.min(gap, seg(k.at, a, b) - k.r);
  for (const k of w.course.mines ?? []) gap = Math.min(gap, seg(k, a, b) - 0.55);
  const own = (p: Vec) => hyp(p.x - a.x, p.y - a.y) < 0.01 || hyp(p.x - b.x, p.y - b.y) < 0.01;
  for (const pt of w.course.portals)
    for (const [p, r] of [
      [pt.a, 0.6],
      [pt.b, pt.oneWay ? 0 : 0.6],
    ] as const)
      if (!own(p)) gap = Math.min(gap, seg(p, a, b) - r);
  for (const k of w.course.wild?.kegs ?? []) gap = Math.min(gap, seg(k, a, b) - KEG.r);
  for (const k of w.course.wild?.platforms ?? []) if (k.kind === "sheep") gap = Math.min(gap, segGap(a, b, k.a, k.b) - k.r);
  return gap - BALL_R;
}

export function clearRoll(w: World, leg: Leg): string | null {
  const c = w.course,
    wild = wildOf(c),
    { from: a, to: b } = leg;
  const L = hyp(b.x - a.x, b.y - a.y);
  if (L < 0.5) return "a leg of no length";
  if (solidGap(w, a, b) < RHO) return `${leg.piece}: something solid by the line`;
  for (const k of wild.planets) if (seg(k.at, a, b) < k.r + RHO) return `${leg.piece}: a planet pulls at the line`;
  for (const k of wild.cannons)
    if (seg(k.at, a, b) < k.r + RHO && !(leg.kind === "roll" && hyp(k.at.x - b.x, k.at.y - b.y) < 0.01))
      return `${leg.piece}: a cannon on the line`;
  const f = v((b.x - a.x) / L, (b.y - a.y) / L);
  const tilted = c.zones.filter((z) => LEVEL.has(z.kind));
  const dark = wild.surge ?? [];
  for (let d = -RHO; d <= L + RHO; d += LATTICE)
    for (let s = -RHO; s <= RHO + 1e-9; s += LATTICE) {
      const over = d < 0 ? d : d > L ? d - L : 0;
      if (over && hyp(over, s) > RHO) continue;
      const p = v(a.x + f.x * d - f.y * s, a.y + f.y * d + f.x * s);
      const g = groundAt(w, p);
      if (bare(g) && !(HAZARDS.includes(g) && deckUnderEver(wild, p))) return `${leg.piece}: ${g} on the line`;
      if (dark.some((poly) => inPoly(p, poly))) return `${leg.piece}: dark stone on the line`;
      if (tilted.some((z) => inPoly(p, z.poly))) return `${leg.piece}: a slope on the line`;
    }
  return null;
}

const deckUnderEver = (wild: Wild, p: Vec) =>
  wild.platforms.some(
    (d) =>
      d.kind === "ferry" &&
      [d.a, d.b].some((at) => {
        const dx = p.x - at.x,
          dy = p.y - at.y;
        return Math.abs(dx * d.dir.x + dy * d.dir.y) <= d.hl && Math.abs(dy * d.dir.x - dx * d.dir.y) <= d.hw;
      }),
  );

function moverGap(m: Mover, p: Vec, t: number): number {
  const pose = poseOf(m, t);
  if (pose.kind === "windmill" && m.kind === "windmill") return pose.closed ? seg(p, m.mouth[0], m.mouth[1]) - WINDMILL_R : Infinity;
  if (pose.kind === "door" && m.kind === "door") return pose.closed ? seg(p, m.a, m.b) - DOOR.r : Infinity;
  if (pose.kind === "spinner" && m.kind === "spinner") {
    let gap = Infinity;
    for (let k = 0; k < m.arms; k++) {
      const a = pose.angle + (k * Math.PI * 2) / m.arms;
      gap = Math.min(gap, seg(p, m.at, v(m.at.x + dcos(a) * m.L, m.at.y + dsin(a) * m.L)) - m.w / 2);
    }
    return gap;
  }
  if (pose.kind === "sweeper" && m.kind === "sweeper")
    return seg(p, m.at, v(m.at.x + dcos(pose.angle) * m.L, m.at.y + dsin(pose.angle) * m.L)) - m.w / 2;
  return -1;
}
const moverReach = (m: Mover): { at: Vec; r: number } =>
  m.kind === "spinner" || m.kind === "sweeper"
    ? { at: m.at, r: m.L + m.w }
    : m.kind === "windmill"
      ? { at: m.hub, r: 2.2 }
      : { at: v((m.a.x + m.b.x) / 2, (m.a.y + m.b.y) / 2), r: hyp(m.a.x - m.b.x, m.a.y - m.b.y) / 2 + 0.5 };

type Clock = { movers: Mover[]; traffic: Traffic[]; tides: Tide[]; decks: boolean };
function clockOf(c: Course, a: Vec, b: Vec): Clock {
  const wild = wildOf(c);
  const room = RHO + BALL_R + 0.1;
  return {
    movers: c.movers.filter((m) => {
      const { at, r } = moverReach(m);
      return seg(at, a, b) < r + room;
    }),
    traffic: wild.traffic.filter((tr) => segGap(a, b, ...lane(tr)) < tr.r + room),
    tides: wild.tides.filter((td) => {
      for (let i = 0; i <= 40; i++) if (inPoly(v(a.x + ((b.x - a.x) * i) / 40, a.y + ((b.y - a.y) * i) / 40), td.poly)) return true;
      return false;
    }),
    decks: wild.platforms.length > 0,
  };
}

function safeAt(w: World, k: Clock, p: Vec, t: number, spare = RHO, live?: Live) {
  const room = spare + BALL_R;
  for (const m of k.movers) if (moverGap(m, p, t) < room) return false;
  for (const tr of k.traffic)
    for (let j = 0; j < tr.n; j++) {
      const u = roadUser(tr, j, roadClock(live, t));
      if (seg(p, u.tail, u.nose) - tr.r < room) return false;
    }
  for (const td of k.tides)
    if (drowns(td, t) && [v(0, 0), ...AROUND].some((o) => inPoly(v(p.x + o.x * spare, p.y + o.y * spare), td.poly))) return false;
  if (k.decks)
    for (const o of [v(0, 0), ...AROUND]) {
      const q = v(p.x + o.x * spare, p.y + o.y * spare);
      if (HAZARDS.includes(groundAt(w, q))) {
        const d = deckUnder(wildOf(w.course), q, t);
        if (!d || hyp(d.vel.x, d.vel.y) > 1e-9) return false;
      }
    }
  return true;
}

type Track = { at: (x: number) => Vec; length: number };
const straight = (a: Vec, b: Vec): Track => {
  const L = hyp(b.x - a.x, b.y - a.y) || 1;
  return { at: (x) => v(a.x + ((b.x - a.x) * x) / L, a.y + ((b.y - a.y) * x) / L), length: L };
};
function warped(from: Vec, mouth: Vec, exit: Vec, to: Vec, line: Vec): { track: Track; aim: Vec } {
  const L1 = hyp(mouth.x - line.x, mouth.y - line.y) || 1,
    L2 = hyp(to.x - exit.x, to.y - exit.y);
  const f = v((to.x - exit.x) / L2, (to.y - exit.y) / L2);
  const aim = v(mouth.x + f.x * L1, mouth.y + f.y * L1);
  const ray = straight(from, aim);
  let enters = 0;
  while (enters < L1 + 2 && hyp(ray.at(enters).x - mouth.x, ray.at(enters).y - mouth.y) >= 0.6) enters += 0.01;
  const d = ray.at(1),
    way = v(d.x - from.x, d.y - from.y);
  return {
    track: { at: (x) => (x < enters ? ray.at(x) : v(exit.x + way.x * (x - enters), exit.y + way.y * (x - enters))), length: enters + L2 },
    aim,
  };
}

const STRIDE = 0.05;
function gripOf(w: World, path: Track) {
  const seen: number[] = [];
  return (x: number) => {
    const k = Math.floor(x / STRIDE);
    if (seen[k] === undefined) {
      const g = groundAt(w, path.at((k + 0.5) * STRIDE));
      seen[k] = DECEL[HAZARDS.includes(g) ? "bridge" : g];
    }
    return seen[k];
  };
}
function roll(grip: (x: number) => number, v0: number, enough = Infinity, out?: number[]) {
  let x = 0,
    s = v0;
  for (let k = 0; k < 20 * TPS && x < enough; k++) {
    if (s < 0.12) break;
    s = Math.max(0, s - (grip(x) + s * 0.12) * DT);
    x += s * DT;
    out?.push(x);
  }
  return x;
}

const HALVINGS = 26;
export function strike(w: World, path: Track, past: number) {
  const L = path.length + past,
    grip = gripOf(w, path);
  let lo = 0,
    hi = TOP;
  if (roll(grip, hi, L) < L) return null;
  for (let k = 0; k < HALVINGS; k++) {
    const m = (lo + hi) / 2;
    if (roll(grip, m, L) < L) lo = m;
    else hi = m;
  }
  const out = [0];
  roll(grip, hi, Infinity, out);
  return { speed: hi, path: out };
}

const ME = "me";
export function standAt(c: Course, at: Vec, tick = 0): WorldState {
  const s = newWorld({ ...c, tee: at, tees: [] }, { rules: { ...KIT } });
  s.tick = tick;
  applyCmd(s, { ...c, tee: at, tees: [] }, { tick, by: ME, seq: 0, kind: "join" });
  return s;
}

export function openShare(w: World, a: Vec, b: Vec, samples = 60) {
  const k = clockOf(w.course, a, b);
  if (!k.movers.length && !k.traffic.length && !k.tides.length) return 1;
  const hit = strike(w, straight(a, b), 0);
  if (!hit) return 0;
  const L = hyp(b.x - a.x, b.y - a.y);
  const f = v((b.x - a.x) / L, (b.y - a.y) / L);
  let n = 0;
  for (let i = 0; i < samples; i++) {
    const t0 = i * 0.437;
    let ok = true;
    for (let j = 0; j < hit.path.length && ok; j += 6)
      ok = safeAt(w, { ...k, decks: false }, v(a.x + f.x * hit.path[j], a.y + f.y * hit.path[j]), t0 + j * DT);
    if (ok) n++;
  }
  return n / samples;
}

export function aimLeg(s: WorldState, w: World, legs: Leg[], i: number, me: Ball): Struck | string {
  const c = w.course,
    wild = wildOf(c),
    leg = legs[i];
  const last = i === legs.length - 1,
    fires = legs[i + 1]?.kind === "cannon",
    goes = legs[i + 1]?.kind === "portal" ? legs[i + 1] : null;
  const clock = clockOf(c, leg.from, leg.to);
  const riding = me.ride;
  const spot = (t: number) => (riding ? carried(wild, riding, t) : v(me.x, me.y));
  const way = (at: Vec) => (goes ? warped(at, leg.to, goes.from, goes.to, leg.from) : { track: straight(at, leg.to), aim: leg.to });
  const plan = (at: Vec) => strike(w, way(at).track, last || (goes && i + 2 === legs.length) ? 0.35 : fires ? 3 : 0);
  let hit = riding ? null : plan(spot(0));
  if (!riding && !hit) return `${leg.piece}: too far`;
  const timed = riding || clock.movers.length + clock.traffic.length + clock.tides.length > 0 || clock.decks;
  const spare = riding ? RHO : Math.max(0, RHO - hyp(me.x - leg.from.x, me.y - leg.from.y));
  let launch = -1,
    at = spot(0),
    blocked = 0;
  for (let T = s.tick + 1; T < s.tick + LOOK; T += EVERY) {
    if (!timed) {
      launch = T;
      break;
    }
    if (riding) {
      const now = spot(T * DT);
      if (hyp(now.x - leg.from.x, now.y - leg.from.y) > RHO) continue;
      if (!hit || hyp(now.x - at.x, now.y - at.y) > 1e-6) hit = plan(now);
      at = now;
      if (!hit) return `${leg.piece}: too far off the ferry`;
    }
    const { track } = way(at);
    const L = track.length;
    const far = L + (last ? 1 : 1e-3);
    const fits = (j: number) => safeAt(w, clock, track.at(hit!.path[j]), (T + j) * DT, spare, s.live);
    if (blocked < hit!.path.length && hit!.path[blocked] <= far && !fits(blocked)) continue;
    let ok = true;
    for (const step of [STEP, 1])
      for (let j = 0; j < hit!.path.length && ok && hit!.path[j] <= far; j += step)
        if (!fits(j)) {
          ok = false;
          blocked = j;
        }
    if (ok) {
      launch = T;
      break;
    }
  }
  if (launch < 0) return `${leg.piece}: the gap never comes`;
  const from = spot(launch * DT),
    { aim } = way(from);
  return { tick: launch, a: datan2(aim.y - from.y, aim.x - from.x), p: hit!.speed / maxSpeedOf(me) };
}

export function certify(c: Course, legs: Leg[], from = 0, w = compile(c), off: Vec = v(0, 0), tick0 = 0, slow = false): Proof | string {
  const start = legs[from].from;
  let s = standAt(c, v(start.x + off.x, start.y + off.y), tick0);
  if (slow && s.live?.light) Object.assign(s.live.light, { slow: true, tau: tick0 * DT, from: tick0 * DT });
  const shots: Struck[] = [],
    rests: Vec[] = [],
    open: number[] = [];
  for (let i = from; i < legs.length; i++) {
    const leg = legs[i];
    const me = s.balls[0];
    if (!me) return "the ball's gone";
    if (leg.kind === "ride") {
      if (!me.ride) return "missed the ferry";
      continue;
    }
    if (leg.kind === "cannon") {
      if (hyp(me.x - leg.to.x, me.y - leg.to.y) > RHO) return `the cannon missed by ${hyp(me.x - leg.to.x, me.y - leg.to.y).toFixed(2)}`;
      continue;
    }
    if (leg.kind === "portal") {
      if (hyp(me.x - leg.to.x, me.y - leg.to.y) > RHO) return `the portal missed by ${hyp(me.x - leg.to.x, me.y - leg.to.y).toFixed(2)}`;
      continue;
    }
    const last = i === legs.length - 1,
      fires = legs[i + 1]?.kind === "cannon",
      goes = legs[i + 1]?.kind === "portal" ? legs[i + 1] : null,
      ends = goes ? goes.to : leg.to;
    const next = aimLeg(s, w, legs, i, me);
    if (typeof next === "string") return next;
    const launch = next.tick;
    advance(s, w, launch, []);
    const ball = s.balls[0];
    const shot = { tick: launch, a: next.a, p: next.p };
    applyCmd(s, c, { ...shot, by: ME, seq: shots.length + 1, kind: "shot" });
    shots.push(shot);
    const before = ball.strokes;
    let sunk = false;
    for (let k = 0; k < 130; k++) {
      advance(s, w, s.tick + 60, []);
      if (s.events.some((e) => e.ev.type === "sink")) sunk = true;
      s.events.length = 0;
      const b = s.balls[0];
      if (sunk || !b || b.mode === "aim") break;
    }
    if (sunk && (fires || goes) && i + 2 === legs.length) return { shots, rests, open, ticks: s.tick };
    if (last) return sunk ? { shots, rests, open, ticks: s.tick } : "the last putt missed";
    const b = s.balls[0];
    if (!b || b.strokes !== before) return `${leg.piece}: went out in the engine`;
    if (sunk) return "went in early";
    const miss = b.ride ? hyp(b.ride.x, b.ride.y) : hyp(b.x - ends.x, b.y - ends.y);
    if (!fires && miss > RHO) return `${leg.piece}: stopped ${miss.toFixed(2)} away in the engine`;
    if (!fires && !b.ride && legs[i + 1]?.kind !== "ride" && !calm(w, b)) return `${leg.piece}: no place to rest`;
    rests.push(v(b.x, b.y));
    s = { ...s };
  }
  return "the line doesn't end";
}

export function checkLine(c: Course, legs: Leg[], w = compile(c)): string | null {
  for (const leg of legs) {
    if (leg.kind !== "roll" && leg.kind !== "portal") continue;
    const why = clearRoll(w, leg);
    if (why) return why;
  }
  const cup = legs.at(-1)!.to;
  if (legs.some((g, i) => i < legs.length - 1 && g.kind === "roll" && seg(cup, g.from, g.to) < CUP_R + RHO + 1))
    return "the cup is on the way";
  return null;
}
