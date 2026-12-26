import {
  BALL_R,
  boom,
  CUP_SAFE_R,
  explode,
  spare,
  HAZARDS,
  groundUnder,
  inPoly,
  LASER_R,
  MINE_R,
  PAD_SAFE_R,
  portalPoint,
  SOFT_PROPS,
  untouchable,
  type Course,
  type Ev,
  type Mover,
  type Patch,
  type Sim,
  type Vec,
  type World,
} from "./engine";
import { hyp } from "./dmath";
import { carried, FOOT, footAt, footWalks, KEG, lane, LIGHT, roadClock, roadUser, SURGE, surging, type Live, type Traffic } from "./wild";

type Player = Sim & { id: string };
type Mine = { x: number; y: number; live: boolean; laid?: boolean; by?: string; on?: { i: number; x: number; y: number } };
export type Scene = {
  live?: Live;
  tick: number;
  balls: Player[];
  mines: Mine[];
  patches: Patch[];
  gone: boolean[];
  strikes: { x: number; y: number; t: number; by?: string }[];
};
type Say = (ev: Ev, id?: string) => void;

export const scaleOf = (c: Course) => c.wild?.scale ?? 1;
const inPlay = (b: Sim) => b.mode === "aim" || b.mode === "roll";
const far = (a: Vec, b: Vec) => hyp(a.x - b.x, a.y - b.y);

export function newLive(c: Course): Live {
  const w = c.wild;
  return {
    felled: c.props.map(() => false),
    broken: c.movers.map(() => false),
    wrecked: (w?.traffic ?? []).map(() => false),
    kegs: (w?.kegs ?? []).map(() => KEG.whole),
    fog: (w?.fog ?? []).map(() => 0),
    scout: (w?.fog ?? []).map(() => null),
    own: c.bumpers.map(() => null),
    trails: [],
    due: [],
    ...(w?.light ? { light: { slow: false, tau: 0, from: 0, flip: -1 } } : {}),
    ...(w?.surge?.length ? { surge: { shots: 0, at: -1 } } : {}),
    ...(w?.foot ? { foot: { a: { ...w.foot }, b: { ...w.foot }, from: 0 } } : {}),
  };
}
export const copyLive = (l: Live): Live => structuredClone(l);

const REVEAL = { roll: 4, rest: 6, air: 8, blast: 3 };
const RIDE_MISS = 0.05;
function restGap(c: Course, b: Sim, q: Vec) {
  if (!b.ride) return far(q, b);
  const p = c.wild!.platforms[b.ride.i],
    { x, y } = b.ride;
  return (
    RIDE_MISS +
    (p.kind === "disc" ? Math.abs(far(q, p.at) - hyp(x, y)) : nearest(q, { x: p.a.x + x, y: p.a.y + y }, { x: p.b.x + x, y: p.b.y + y }))
  );
}
const uncovers = (c: Course, b: Sim, q: Vec) => restGap(c, b, q) < REVEAL.rest;
export const puffBit = (k: number) => (1 << k) >>> 0;
export const cleared = (l: Live, bank: number, k: number) => (l.fog[bank] & puffBit(k)) >>> 0 > 0;
function lift(s: Scene, c: Course, at: Vec, r: number, only: (q: Vec) => boolean = () => true) {
  (c.wild?.fog ?? []).forEach((bank, i) =>
    bank.forEach((q, k) => {
      if (far(q, at) < r && only(q)) s.live!.fog[i] = (s.live!.fog[i] | puffBit(k)) >>> 0;
    }),
  );
}
export function blowFog(s: Scene, c: Course, from: Vec, dir: Vec, reach: number) {
  (c.wild?.fog ?? []).forEach((bank, i) =>
    bank.forEach((q, k) => {
      const along = (q.x - from.x) * dir.x + (q.y - from.y) * dir.y,
        off = Math.abs((q.x - from.x) * dir.y - (q.y - from.y) * dir.x);
      if (along > -2 && along < reach && off < 7) s.live!.fog[i] = (s.live!.fog[i] | puffBit(k)) >>> 0;
    }),
  );
}

const lightKeg = (s: Scene, i: number, t: number) => {
  if (s.live!.kegs[i] === KEG.whole) s.live!.kegs[i] = t;
};
export function detonate(s: Scene, c: Course, at: Vec, r: number, say: Say, not?: string, by?: string) {
  const t = s.tick / 240;
  for (const b of s.balls)
    if (b.id !== not && inPlay(b) && b.z < 3 && far(b, at) < r + b.r && boom(c, b, at.x, at.y, 20) && by && by !== b.id) spare(b);
  (c.wild?.kegs ?? []).forEach((k, i) => far(k, at) < r + KEG.r + 0.6 && lightKeg(s, i, t + 0.25));
  for (const m of s.mines)
    if (m.live && far(m, at) < r) {
      m.live = false;
      say({ type: "mine", x: m.x, y: m.y, power: 1 });
      detonate(s, c, m, MINE_R, say, undefined, m.by);
    }
  lift(s, c, at, Math.max(6, r * REVEAL.blast));
}

const hubOf = (m: Mover): Vec => (m.kind === "windmill" ? m.hub : "at" in m ? m.at : { x: (m.a.x + m.b.x) / 2, y: (m.a.y + m.b.y) / 2 });
function strikeLaser(s: Scene, c: Course, at: Vec & { by?: string }, say: Say) {
  const live = s.live!,
    t = s.tick / 240,
    r = LASER_R * scaleOf(c);
  c.bumpers.forEach((b, i) => {
    if (far(b.at, at) < r + b.r) s.gone[i] = true;
  });
  c.props.forEach((p, i) => {
    if (p.solid && SOFT_PROPS.includes(p.kind) && far(p.at, at) < r + p.r) live.felled[i] = true;
  });
  c.movers.forEach((m, i) => {
    if (m.kind !== "slider" && far(hubOf(m), at) < r) live.broken[i] = true;
  });
  (c.wild?.traffic ?? []).forEach((tr, i) => {
    if (touchesLane(tr, live, t, at, r)) live.wrecked[i] = true;
  });
  detonate(s, c, at, r, say, undefined, at.by);
  c.portals.forEach((_, i) => {
    for (const end of [0, 1])
      if (far(portalPoint(c, i * 2 + end), at) < 2) detonate(s, c, portalPoint(c, i * 2 + 1 - end), 2, say, undefined, at.by);
  });
  lift(s, c, at, 10 * scaleOf(c));
  say({ type: "boom", x: at.x, y: at.y, power: 1 });
}
const nearest = (p: Vec, a: Vec, b: Vec) => {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    l2 = dx * dx + dy * dy;
  const u = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return hyp(p.x - a.x - dx * u, p.y - a.y - dy * u);
};
function touchesLane(tr: Traffic, live: Live, t: number, at: Vec, r: number) {
  for (let j = 0; j < tr.n; j++) {
    const u = roadUser(tr, j, roadClock(live, t));
    if (nearest(at, u.tail, u.nose) < tr.r + r) return true;
  }
  return false;
}
const minedLanes = (s: Scene, c: Course, m: Mine) =>
  (c.wild?.traffic ?? []).filter((tr, i) => !s.live!.wrecked[i] && nearest(m, ...lane(tr)) < tr.r + 0.25);

const surgeDue = ({ live, balls }: Scene) =>
  !!live?.surge && live.surge.at < 0 && live.surge.shots >= Math.min(SURGE.most, balls.length + 1) && balls.every((b) => b.mode !== "roll");
export const stirring = (s: Scene, c: Course) => {
  const l = s.live;
  if (!l) return false;
  const t = s.tick / 240;
  return (
    l.kegs.some((k) => k >= 0) ||
    footWalks(l, t) ||
    (!!l.light && l.light.flip >= 0) ||
    (!!l.surge && (l.surge.at >= 0 || surgeDue(s))) ||
    (c.wild?.fog ?? []).some((bank, i) =>
      bank.some((q, k) => !cleared(l, i, k) && s.balls.some((b) => b.mode === "aim" && uncovers(c, b, q))),
    ) ||
    s.mines.some((m) => m.live && m.laid && minedLanes(s, c, m).length > 0)
  );
};

function walkTo(s: Scene, c: Course, noise: Vec, power: number) {
  const live = s.live!,
    t = s.tick / 240,
    at = footAt(live, t)!;
  const L = far(noise, at);
  if (power <= FOOT.hears || L < 0.5) return false;
  const want = Math.min(L, FOOT.far * power);
  const rings = [
    ...[c.cup, ...(c.cups ?? [])].map((k) => ({ k, r: CUP_SAFE_R })),
    ...[c.tee, ...(c.tees ?? []), ...(c.checkpoints ?? [])].map((k) => ({ k, r: PAD_SAFE_R })),
  ];
  let go = 0;
  for (let d = 0.25; d <= want; d += 0.25) {
    const p = { x: at.x + ((noise.x - at.x) * d) / L, y: at.y + ((noise.y - at.y) * d) / L };
    if (rings.some(({ k, r }) => far(p, k) < r + FOOT.reach && far(p, k) < far(at, k))) break;
    go = d;
  }
  live.foot = { a: at, b: { x: at.x + ((noise.x - at.x) * go) / L, y: at.y + ((noise.y - at.y) * go) / L }, from: t };
  return true;
}

export function shotFired(s: Scene, c: Course, b: Player, power: number, say: Say) {
  const live = s.live!;
  if (live.surge) live.surge.shots++;
  if (live.foot) {
    if (walkTo(s, c, b, power)) say({ type: "roar", x: live.foot.a.x, y: live.foot.a.y, power });
    live.foot.not = b.id;
  }
  if (c.wild?.trace) live.trails = [...live.trails.filter((k) => k.by !== b.id), { by: b.id, pts: [{ x: b.x, y: b.y }] }];
}

const ROLL_ON = { gap: 1.4, most: 40 };
function trace(live: Live, b: Player) {
  const k = live.trails.find((q) => q.by === b.id);
  if (!k || k.done) return;
  const last = k.pts[k.pts.length - 1],
    d = far(b, last);
  if (b.mode !== "roll" || b.z > 0 || d > 3 || k.pts.length >= ROLL_ON.most) {
    if (b.mode === "aim" && d > 0.3 && d <= 3) k.pts.push({ x: b.x, y: b.y });
    k.done = true;
  } else if (d >= ROLL_ON.gap) k.pts.push({ x: b.x, y: b.y });
}

export function beforeBalls(s: Scene, w: World, say: Say) {
  const c = w.course,
    live = s.live!,
    t = s.tick / 240;
  for (let k = 0; k < s.strikes.length; k++) {
    if (t + 1 / 240 < s.strikes[k].t) continue;
    const [at] = s.strikes.splice(k--, 1);
    strikeLaser(s, c, at, say);
  }
  live.kegs.forEach((blow, i) => {
    if (blow < 0 || t < blow) return;
    live.kegs[i] = KEG.gone;
    const at = c.wild!.kegs![i];
    say({ type: "boom", x: at.x, y: at.y, power: 0.8 });
    detonate(s, c, at, KEG.blast, say);
  });
  const l = live.light;
  if (l && l.flip >= 0 && t >= l.flip) {
    live.light = { slow: !l.slow, tau: roadClock(live, l.flip), from: l.flip, flip: -1 };
    say({ type: "light", x: 0, y: 0, power: live.light.slow ? 0 : 1 });
  }
  if (live.surge && live.surge.at >= 0 && t >= live.surge.at + SURGE.glow + SURGE.up) live.surge.at = -1;
  const foot = footAt(live, t);
  if (foot)
    for (const b of s.balls) {
      if (b.id === live.foot!.not || !inPlay(b) || b.z > 1 || untouchable(c, b) || far(b, foot) > FOOT.reach) continue;
      explode(b);
      say({ type: "roar", x: foot.x, y: foot.y, power: 1 }, b.id);
    }
  for (const m of s.mines)
    if (m.live && m.laid && minedLanes(s, c, m).some((tr) => touchesLane(tr, live, t, m, 0.25))) {
      m.live = false;
      say({ type: "mine", x: m.x, y: m.y, power: 1 });
      detonate(s, c, m, MINE_R, say, undefined, m.by);
    }
}

export function rideAlong(s: Scene, c: Course) {
  if (!c.wild) return;
  const t = s.tick / 240;
  for (const m of [...s.mines, ...s.patches]) if (m.on) Object.assign(m, carried(c.wild, m.on, t));
}

export function goOff(s: Scene, c: Course, say: Say) {
  for (const d of s.live!.due.splice(0)) detonate(s, c, d, d.r, say, d.not, d.by);
}

export function afterBalls(s: Scene, w: World, say: Say, give: (b: Player) => void) {
  const c = w.course,
    live = s.live!,
    t = s.tick / 240;
  const banks = c.wild?.fog ?? [];
  for (const b of s.balls) {
    if (c.wild?.trace) trace(live, b);
    if (banks.length && inPlay(b)) {
      banks.forEach((bank, i) => {
        if (live.scout[i] || b.mode !== "roll" || !bank.some((q) => far(q, b) < q.r)) return;
        live.scout[i] = b.id;
        b.scout = true;
      });
      if (b.mode === "roll") lift(s, c, b, b.z > 0.5 ? REVEAL.air : REVEAL.roll);
      else if (b.modeT === 0) lift(s, c, b, REVEAL.rest, (q) => uncovers(c, b, q));
    }
    if (b.scout && b.mode !== "roll") {
      if (b.mode === "aim") give(b);
      delete b.scout;
    }
    if (live.light && live.light.flip < 0 && b.mode === "roll" && !b.knocked && b.z <= 0 && onRoad(c, b)) {
      live.light.flip = t + LIGHT.amber;
      say({ type: "light", x: b.x, y: b.y, power: 0.5 });
    }
  }
  if (live.surge && surgeDue(s)) {
    live.surge.shots = 0;
    live.surge.at = t;
    say({ type: "surge", x: 0, y: 0, power: 1 });
  }
}
const onRoad = (c: Course, b: Vec) => c.zones.some((z) => z.kind === "road" && inPoly(b, z.poly));
export const surgePips = (s: { balls: unknown[]; live?: Live }) => ({
  lit: s.live?.surge?.shots ?? 0,
  of: Math.min(SURGE.most, s.balls.length + 1),
});

export const stranded = (w: World, b: Sim) =>
  b.mode === "aim" && !b.ride && HAZARDS.includes(groundUnder(w, b)) && !surging(b.live, b.t) && b.r === BALL_R;
