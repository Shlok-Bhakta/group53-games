import {
  activate,
  BAG_SIZE,
  BALL_R,
  blast,
  BLIND_S,
  boom,
  byTheCup,
  carry,
  explode,
  spare,
  brake,
  closest,
  compile,
  CUP_SAFE_R,
  dartPath,
  DT,
  reaches,
  restless,
  fireTargeted,
  FREEZE_S,
  hop,
  knock,
  landStrikes,
  newSim,
  onPad,
  PAD,
  PAD_SAFE_R,
  PLACED_BUMPER,
  placedBumperR,
  rng,
  untouchable,
  usable,
  AFTER,
  setMode,
  shoot,
  stepBall,
  standable,
  SHIELD_S,
  TARGETED,
  type Course,
  type Ev,
  type Patch,
  type Power,
  type Sim,
  type Vec,
  type World,
  drawItem,
  groundAt,
  groundUnder,
  HAZARDS,
  nearSegs,
  phaseOf,
  poseOf,
} from "./engine";
import { dcos, dsin, DTWO_PI, hyp } from "./dmath";
import {
  afterBalls,
  beforeBalls,
  blowFog,
  copyLive,
  goOff,
  newLive,
  rideAlong,
  scaleOf,
  shotFired,
  stirring,
  stranded,
  type Scene,
} from "./live";
import { carried, deckUnder, type Live, type Ride } from "./wild";

export const TPS = 240;
export const BOX_BACK = 20 * TPS;
export const BUMPER_BACK = 25 * TPS;
export const MINE_BACK = 15 * TPS;
export const SINK_RESPAWN = 1.6;
export const REACH = 12;
export const MISSILE = { speed: 15, turn: 4, life: 6, hit: 20 };
export const PISTOL = { range: 22, hit: 18, stun: 3 };
export const ELEPHANT = { range: 16, hit: 30, stun: 2, recoil: 16 };
export const STORM = { r: 5, life: 7, every: 0.8, bolt: 1.8, hit: 15, stun: 1.5 };
export const FREEZE_R = 4.2;
const STEAL_SPEED = 8;
export const RAM = { speed: 20, keep: 0.85, kinderKeep: 0.55 };
const FROM_TEE = 1;
export const SHOVE = { range: 16, speed: 9 };
export const TELEPORT = { range: 14 };
export const PICKPOCKET = { range: 10 };
export const ROUND_S = 30;
export const ROUNDS = { honey: 2, ice: 2, wind: 1, mine: 4 };
export const GRACE_MS = 60_000;
export const KIT = { cap: 99, turns: false, knockFree: true, markR: 0, respawn: true, v: 2, kit: 1 };
const SOFT_SHOVE = { speed: 7, far: 1.4 };
const LASTS = { honey: 2, ice: 2, wind: 1, pad: 3, bumper: 3 };
const TELE_R = 0.4;

export type CmdKind = "join" | "leave" | "shot" | "use" | "fire" | "hop" | "brake" | "reset" | "turn" | "pickup" | "end" | "drop";
export type Cmd = {
  tick: number;
  by: string;
  seq: number;
  kind: CmdKind;
  a?: number;
  p?: number;
  i?: number;
  x?: number;
  y?: number;
  bag?: Power[];
  item?: Power;
};

export type Mine = {
  x: number;
  y: number;
  live: boolean;
  fixed: boolean;
  back: number;
  laid?: boolean;
  by?: string;
  rounds?: number;
  until?: number;
  on?: Ride;
};
export type Ball = Sim & {
  id: string;
  holes: number;
  color: number;
  startBag: Power[];
  carry: Power[] | null;
  turnShots?: number;
  ended?: boolean;
  guard?: number;
};
export type Rules = {
  cap: number;
  turns: boolean;
  knockFree: boolean;
  markR: number;
  behind?: string[];
  respawn?: boolean;
  v?: number;
  last?: string;
  kit?: number;
};
export type Done = { id: string; strokes: number; bag: Power[]; how: "sunk" | "picked"; tick: number };
export const UNTIL_NEXT_TURN = 1e9;
export type Missile = { x: number; y: number; vx: number; vy: number; target: string; by: string; until: number };
export type Storm = { x: number; y: number; r: number; until: number; next: number };
export type WorldState = {
  tick: number;
  seed: number;
  collide: boolean;
  balls: Ball[];
  boxes: boolean[];
  boxBack: number[];
  gone: boolean[];
  goneBack: number[];
  mines: Mine[];
  strikes: { x: number; y: number; t: number; by?: string }[];
  patches: Patch[];
  missiles: Missile[];
  storms: Storm[];
  rules?: Rules;
  turn?: string | null;
  done?: Done[];
  live?: Live;
  events: WorldEvent[];
};
export type WorldEvent = { tick: number; id: string; ev: Ev; strokes?: number };

export function newWorld(course: Course, opts: { seed?: number; collide?: boolean; rules?: Rules } = {}): WorldState {
  return {
    ...(opts.rules ? { rules: opts.rules, turn: null, done: [] } : {}),
    tick: 0,
    seed: opts.seed ?? 53,
    collide: opts.collide ?? true,
    balls: [],
    boxes: course.boxes.map(() => false),
    boxBack: course.boxes.map(() => -1),
    gone: course.bumpers.map(() => false),
    goneBack: course.bumpers.map(() => -1),
    mines: (course.mines ?? []).map((m) => ({ x: m.x, y: m.y, live: true, fixed: true, back: -1 })),
    strikes: [],
    patches: [],
    missiles: [],
    storms: [],
    ...(opts.rules?.kit ? { live: newLive(course) } : {}),
    events: [],
  };
}

export const cmdOrder = (a: Cmd, b: Cmd) => a.tick - b.tick || (a.by < b.by ? -1 : a.by > b.by ? 1 : 0) || a.seq - b.seq;

function idSeed(id: string) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

export const tees = (c: Course) => [c.tee, ...(c.tees ?? [])];
function freeTee(s: WorldState, c: Course, from = 0): Vec {
  const all = tees(c);
  for (let k = 0; k < all.length; k++) {
    const t = all[(from + k) % all.length];
    if (s.balls.every((b) => b.mode === "sunk" || hyp(b.x - t.x, b.y - t.y) > 1.4)) return t;
  }
  return all[from % all.length];
}

function link(s: WorldState, b: Ball) {
  b.boxes = s.boxes;
  b.gone = s.gone;
  b.mines = s.mines;
  b.strikes = s.strikes;
  b.patches = s.patches;
  if (s.live) b.live = s.live;
  b.multi = true;
}
const T = (s: WorldState) => s.tick * DT;
const inPlay = (b: Ball) => b.mode === "aim" || b.mode === "roll";
const shielded = (b: Ball, t: number) => t < b.shieldUntil;
function hit(c: Course, b: Ball, from: Vec, speed: number, stun: number, t: number) {
  if (shielded(b, t) || byTheCup(c, b)) return false;
  blast(b, from.x, from.y, speed);
  b.stunUntil = Math.max(b.stunUntil, t + stun);
  return true;
}
function firstOnLine(s: WorldState, me: Ball, from: Vec, dir: Vec, range: number) {
  let best: Ball | null = null,
    bestAlong = range;
  for (const o of s.balls) {
    if (o === me || !inPlay(o)) continue;
    const rx = o.x - from.x,
      ry = o.y - from.y;
    const along = rx * dir.x + ry * dir.y;
    if (along <= 0 || along >= bestAlong) continue;
    const off = Math.abs(rx * dir.y - ry * dir.x);
    if (off < o.r + 0.35) {
      best = o;
      bestAlong = along;
    }
  }
  return { ball: best, along: bestAlong };
}

function place(b: Ball, at: Vec) {
  b.x = at.x;
  b.y = at.y;
  b.vx = b.vy = b.vz = b.z = 0;
  b.rest = { x: at.x, y: at.y };
  b.r = BALL_R;
  b.cartT = 0;
  b.shot = null;
  b.portalLock = -1;
  b.onRamp = false;
  b.ramp = -1;
  b.lipT = 0;
  b.cupScale = 1;
  setMode(b, "aim");
  b.modeT = 0;
}

export function applyCmd(s: WorldState, c: Course, cmd: Cmd, w?: World) {
  let b = s.balls.find((x) => x.id === cmd.by);
  if (cmd.kind === "join") {
    if (b) return;
    const sim = newSim(c, idSeed(cmd.by) % 100000) as Ball;
    let color = cmd.i ?? 0;
    if (cmd.i === undefined) while (s.balls.some((o) => o.color === color)) color++;
    b = Object.assign(sim, { id: cmd.by, holes: 0, color, startBag: [...(cmd.bag ?? [])], carry: null, bag: [...(cmd.bag ?? [])] });
    if (s.rules) {
      b.knockFree = s.rules.knockFree;
      b.turnShots = 0;
      b.lucky = !!s.rules.behind?.includes(b.id);
      if (s.rules.v === 2) {
        b.era = 2;
        if (s.rules.last === b.id) b.last = true;
        if (s.rules.kit) b.kit = s.rules.kit;
      }
    }
    link(s, b);
    place(b, freeTee(s, c, s.balls.length));
    if (s.rules?.respawn) {
      b.home = { x: b.x, y: b.y };
      b.cp = -1;
    }
    b.t = s.tick * DT;
    s.balls.push(b);
    return;
  }
  if (cmd.kind === "turn") {
    if (s.rules?.v === 2) handOver(s);
    s.turn = cmd.by;
    b = s.balls.find((x) => x.id === cmd.by);
    if (b) startTurn(s, b);
    return;
  }
  if (!b) return;
  if (cmd.kind === "leave") {
    s.balls.splice(s.balls.indexOf(b), 1);
    return;
  }
  if (cmd.kind === "pickup") {
    if (s.rules && b.mode !== "sunk") finishBall(s, b, "picked", s.rules.cap);
    return;
  }
  const turns = !!s.rules?.turns;
  if (b.era === 2 && (cmd.kind === "use" || cmd.kind === "fire" || cmd.kind === "end")) {
    b.t = s.tick * DT;
    if (cmd.kind === "end") {
      if (s.turn === cmd.by && (b.turnShots ?? 0) > 0) b.ended = true;
    } else useItem(s, c, b, cmd, w ?? compile(c));
    drain(s, b);
    return;
  }
  if (cmd.kind === "drop") {
    const free = !turns || (s.turn === cmd.by && !(b.turnShots ?? 0));
    if (!b.kit || !b.home || b.mode !== "aim" || !free || hyp(b.x - b.home.x, b.y - b.home.y) < BALL_R) return;
    b.t = s.tick * DT;
    b.strokes++;
    b.turnShots = (b.turnShots ?? 0) + 1;
    b.history = [];
    explode(b);
    b.events.push({ type: "drop", x: b.x, y: b.y, power: 1 });
    drain(s, b);
    return;
  }
  if (turns && (cmd.kind === "shot" || cmd.kind === "use" || cmd.kind === "fire")) {
    if (s.turn !== cmd.by) return;
    if (b.mode === "aim" && (b.turnShots ?? 0) > 0) return;
  }
  b.t = s.tick * DT;
  switch (cmd.kind) {
    case "shot": {
      if (!Number.isFinite(cmd.a) || !Number.isFinite(cmd.p)) return;
      const before = b.strokes;
      const fromTee = !!s.rules?.respawn && b.mode === "aim" && (tees(c).some((k) => hyp(k.x - b.x, k.y - b.y) < FROM_TEE) || onPad(b));

      const from = { x: b.x, y: b.y };
      shoot(b, cmd.a!, cmd.p!);
      if (b.strokes !== before) {
        if (fromTee && b.shot !== "teleport") b.through = true;
        if (b.kit) {
          spend(s, b);
          feelGust(s, b);
          shotFired(scene(s), c, Object.assign(b, from), cmd.p!, say(s));
        }
        b.turnShots = (b.turnShots ?? 0) + 1;
        if (turns && b.blindUntil >= UNTIL_NEXT_TURN) b.blindUntil = 0;
      }
      break;
    }
    case "use": {
      const i = cmd.i ?? -1,
        item = b.bag[i];
      if (b.mode !== "aim") break;
      const t = T(s);
      if (item === "missile") {
        let target: Ball | null = null;
        for (const o of s.balls)
          if (o !== b && inPlay(o) && (!target || hyp(o.x - b.x, o.y - b.y) < hyp(target.x - b.x, target.y - b.y))) target = o;
        if (!target) break;
        b.bag.splice(i, 1);
        const dx = target.x - b.x,
          dy = target.y - b.y,
          d = hyp(dx, dy) || 1;
        s.missiles.push({
          x: b.x,
          y: b.y,
          vx: (dx / d) * MISSILE.speed,
          vy: (dy / d) * MISSILE.speed,
          target: target.id,
          by: b.id,
          until: t + MISSILE.life,
        });
        s.events.push({ tick: s.tick, id: b.id, ev: { type: "missile", x: b.x, y: b.y, power: 1 } });
      } else if (item === "swap") {
        const cup = (o: Ball) => Math.min(...[c.cup, ...(c.cups ?? [])].map((k) => hyp(k.x - o.x, k.y - o.y)));
        let target: Ball | null = null;
        for (const o of s.balls) if (o !== b && o.mode === "aim" && (!target || cup(o) < cup(target))) target = o;
        if (!target || shielded(target, t) || cup(target) >= cup(b)) {
          s.events.push({ tick: s.tick, id: b.id, ev: { type: "fizzle", x: b.x, y: b.y, power: 1 } });
          break;
        }
        b.bag.splice(i, 1);
        const mine = { x: b.x, y: b.y },
          theirs = { x: target.x, y: target.y };
        for (const [o, to] of [
          [b, theirs],
          [target, mine],
        ] as const) {
          o.x = to.x;
          o.y = to.y;
          o.rest = { ...to };
          o.safe = { ...to };
          o.history = [];
          s.events.push({ tick: s.tick, id: o.id, ev: { type: "warp", x: to.x, y: to.y, power: 1 } });
        }
      } else if (item === "horn" || item === "flash") {
        b.bag.splice(i, 1);
        for (const o of s.balls) {
          if (o === b || !inPlay(o) || shielded(o, t) || hyp(o.x - b.x, o.y - b.y) > REACH) continue;
          if (item === "horn") o.rattled = true;
          else o.blindUntil = turns ? UNTIL_NEXT_TURN : t + BLIND_S;
        }
        s.events.push({ tick: s.tick, id: b.id, ev: { type: item, x: b.x, y: b.y, power: 1 } });
      } else {
        activate(b, i);
        if (turns && item === "shield" && b.shieldUntil > t) b.shieldUntil = UNTIL_NEXT_TURN;
      }
      break;
    }
    case "fire": {
      const i = cmd.i ?? -1,
        item = b.bag[i];
      if (!item || !TARGETED.includes(item) || !Number.isFinite(cmd.x) || !Number.isFinite(cmd.y)) return;
      const at = { x: cmd.x!, y: cmd.y! };
      const from = { x: b.x, y: b.y };
      const before = b.bag.length;
      fireTargeted(b, c, i, at);
      if (b.bag.length === before) break;
      const t = T(s);
      const dx0 = at.x - from.x,
        dy0 = at.y - from.y,
        d0 = hyp(dx0, dy0) || 1;
      const dir = { x: dx0 / d0, y: dy0 / d0 };
      if (turns && (item === "freeze" || item === "honey")) {
        const p = s.patches[s.patches.length - 1];
        if (p) Object.assign(p, { until: UNTIL_NEXT_TURN, by: b.id });
      }
      if (item === "freeze") {
        for (const o of s.balls)
          if (inPlay(o) && !shielded(o, t) && hyp(o.x - at.x, o.y - at.y) < FREEZE_R)
            o.frozenUntil = turns ? UNTIL_NEXT_TURN : t + FREEZE_S;
      } else if (item === "storm") {
        s.storms.push({ x: at.x, y: at.y, r: STORM.r, until: t + STORM.life, next: t + 0.5 });
      } else if (item === "pistol" || item === "elephant") {
        const g = item === "pistol" ? PISTOL : ELEPHANT;
        const { ball: o, along } = firstOnLine(s, b, from, dir, g.range);
        const end = { x: from.x + dir.x * along, y: from.y + dir.y * along };
        s.events.push({
          tick: s.tick,
          id: b.id,
          ev: { type: "tracer", x: from.x, y: from.y, x2: end.x, y2: end.y, power: item === "pistol" ? 0.5 : 1 },
        });
        if (o) {
          if (hit(c, o, { x: o.x - dir.x, y: o.y - dir.y }, g.hit, g.stun, t))
            s.events.push({ tick: s.tick, id: o.id, ev: { type: "stun", x: o.x, y: o.y, power: 1 } });
          else s.events.push({ tick: s.tick, id: o.id, ev: { type: "fizzle", x: o.x, y: o.y, power: 1 } });
        }
        if (item === "elephant") {
          b.vx = -dir.x * ELEPHANT.recoil;
          b.vy = -dir.y * ELEPHANT.recoil;
          b.rest = { x: b.x, y: b.y };
          setMode(b, "roll");
        }
      }
      if (item === "mine") {
        const m = s.mines[s.mines.length - 1] as Partial<Mine>;
        m.fixed = false;
        m.back = -1;
      }
      if (item === "railgun") {
        const dx = at.x - from.x,
          dy = at.y - from.y,
          d = hyp(dx, dy) || 1;
        const end = { x: from.x + (dx / d) * 80, y: from.y + (dy / d) * 80 };
        for (const o of s.balls) {
          if (o === b || (o.mode !== "aim" && o.mode !== "roll")) continue;
          const q = closest(o, from, end);
          if (hyp(o.x - q.x, o.y - q.y) < 0.9) boom(c, o, q.x - (dx / d) * 0.5, q.y - (dy / d) * 0.5, 22);
        }
      }
      break;
    }
    case "hop":
      hop(b);
      break;
    case "brake":
      brake(b);
      break;
    case "reset":
      if (!s.rules && (b.mode === "aim" || b.mode === "roll") && b.t >= b.frozenUntil && b.t >= b.stunUntil) {
        place(b, freeTee(s, c, b.color));
        if (!c.open) startOver(b);
      }
      break;
  }
  drain(s, b);
}

export function afterPhase(s: WorldState, b: Ball) {
  if (s.rules?.v !== 2 || !s.rules.turns || s.turn !== b.id || !(b.turnShots ?? 0) || b.ended) return false;
  if (b.mode !== "aim" && b.mode !== "sunk") return false;
  return b.bag.some((p) => AFTER.includes(p) && usable(b, p, true, true));
}
function lingers(s: WorldState, b: Ball) {
  return b.mode === "sunk" && afterPhase(s, b) && s.balls.some((o) => o !== b && inPlay(o));
}

function handOver(s: WorldState) {
  for (const o of [...s.balls]) {
    if (o.guard === 2 && o.id === s.turn) {
      o.guard = 0;
      o.shieldUntil = 0;
    }
    if (o.mode === "sunk") finishBall(s, o, "sunk", o.strokes);
  }
}

const unit = (from: Vec, to: Vec) => {
  const dx = to.x - from.x,
    dy = to.y - from.y,
    d = hyp(dx, dy);
  return d < 1e-9 ? null : { x: dx / d, y: dy / d };
};

const scene = (s: WorldState) => s as Scene & WorldState;
const say =
  (s: WorldState) =>
  (ev: Ev, id = "") =>
    void s.events.push({ tick: s.tick, id, ev });

function spend(s: WorldState, b: Ball) {
  for (const pt of s.patches) if (pt.most && pt.kind !== "wind") (pt.shots ??= {})[b.id] = (pt.shots[b.id] ?? 0) + 1;
}
function wearOut(s: WorldState, w: World) {
  let melted = false;
  for (let i = 0; i < s.patches.length; i++) {
    const pt = s.patches[i];
    if (!pt.most || !pt.shots || pt.kind === "wind") continue;
    const done = Object.entries(pt.shots).some(([id, n]) => n >= pt.most! && s.balls.find((o) => o.id === id)?.mode !== "roll");
    if (!done) continue;
    s.patches.splice(i--, 1);
    melted ||= pt.kind === "ice";
  }
  if (melted) settle(s, w);
}
function feelGust(s: WorldState, b: Ball) {
  const i = s.patches.findIndex((k) => k.kind === "wind" && k.dir && !k.shots?.[b.id]);
  if (i < 0) return;
  const pt = s.patches[i];
  (pt.shots ??= {})[b.id] = 1;
  b.gust = { ...pt.dir! };
  if (s.balls.every((o) => o.mode === "sunk" || pt.shots![o.id])) s.patches.splice(i, 1);
}
function settle(s: WorldState, w: World) {
  for (const o of s.balls) if (stranded(w, o)) explode(o);
}

function covered(s: WorldState, w: World, from: Vec, to: Vec) {
  const d = hyp(to.x - from.x, to.y - from.y);
  const doors = w.course.movers.filter(
    (m, i) => m.kind === "door" && !s.live?.broken[i] && (poseOf(m, T(s)) as { closed: boolean }).closed,
  );
  for (let k = 0.3; k < d; k += 0.3) {
    const p = { x: from.x + ((to.x - from.x) * k) / d, y: from.y + ((to.y - from.y) * k) / d };
    const at = (a: Vec, b: Vec, r: number) => {
      const q = closest(p, a, b);
      return hyp(p.x - q.x, p.y - q.y) < r;
    };
    if (nearSegs(w, p.x, p.y).some((g) => g.h >= COVER && at(g.a, g.b, g.r))) return p;
    if (doors.some((m) => m.kind === "door" && at(m.a, m.b, 0.3))) return p;
  }
  return null;
}
const COVER = 1;

type Spot = { on?: Ride } | null;
function ground(s: WorldState, c: Course, w: World, at: Vec): Spot {
  if ([c.cup, ...(c.cups ?? [])].some((k) => hyp(k.x - at.x, k.y - at.y) < CUP_SAFE_R)) return null;
  if (!HAZARDS.includes(groundAt(w, at))) return {};
  const deck = c.wild ? deckUnder(c.wild, at, T(s)) : null;
  return deck ? { on: rideOf(deck) } : null;
}

function shoveBall(o: Ball, dir: Vec, s: WorldState, c?: Course) {
  if (o.mode === "aim") knock(o);
  else if (!o.knocked) {
    o.knocked = true;
    o.safe = { ...o.rest };
  }
  const speed = o.kit && c ? SOFT_SHOVE.speed * (scaleOf(c) > 1 ? SOFT_SHOVE.far : 1) : SHOVE.speed;
  o.vx = dir.x * speed;
  o.vy = dir.y * speed;
  s.events.push({ tick: s.tick, id: o.id, ev: { type: "shove", x: o.x, y: o.y, power: 1 } });
}

function tracer(s: WorldState, b: Ball, pts: Vec[], power: number) {
  for (let k = 1; k < pts.length; k++)
    s.events.push({
      tick: s.tick,
      id: b.id,
      ev: { type: "tracer", x: pts[k - 1].x, y: pts[k - 1].y, x2: pts[k].x, y2: pts[k].y, power },
    });
}

function onPath(s: WorldState, me: Ball, pts: Vec[]) {
  for (let k = 1; k < pts.length; k++) {
    const from = pts[k - 1],
      seg = hyp(pts[k].x - from.x, pts[k].y - from.y);
    const dir = unit(from, pts[k]);
    if (!dir) continue;
    let best: Ball | null = null,
      bestAlong = seg;
    for (const o of s.balls) {
      if (o === me || o.mode !== "aim") continue;
      const rx = o.x - from.x,
        ry = o.y - from.y;
      const along = rx * dir.x + ry * dir.y;
      if (along <= 0 || along >= bestAlong) continue;
      if (Math.abs(rx * dir.y - ry * dir.x) < o.r + 0.3) {
        best = o;
        bestAlong = along;
      }
    }
    if (best) return { ball: best, pts: [...pts.slice(0, k), { x: from.x + dir.x * bestAlong, y: from.y + dir.y * bestAlong }] };
  }
  return { ball: null, pts };
}

function placeable(s: WorldState, c: Course, w: World, b: Ball, at: Vec, r: number) {
  if (!standable(w, at)) return false;
  if ([c.cup, ...(c.cups ?? [])].some((k) => hyp(k.x - at.x, k.y - at.y) < CUP_SAFE_R + r)) return false;
  for (const o of s.balls) {
    if (o !== b && inPlay(o) && hyp(o.x - at.x, o.y - at.y) < r + o.r + 0.1) return false;
    if (o.home && hyp(o.home.x - at.x, o.home.y - at.y) < PAD_SAFE_R + r) return false;
  }
  if (s.live) {
    if ((c.checkpoints ?? []).some((k) => hyp(k.x - at.x, k.y - at.y) < PAD_SAFE_R + r)) return false;
    if (c.wild?.cannons.some((k) => hyp(k.at.x - at.x, k.at.y - at.y) < k.r + r + BALL_R * 4)) return false;
    if (c.portals.some((k) => [k.a, k.b].some((e) => hyp(e.x - at.x, e.y - at.y) < 2 + r))) return false;
  }
  return tees(c).every((k) => hyp(k.x - at.x, k.y - at.y) >= PAD_SAFE_R + r);
}

function useItem(s: WorldState, c: Course, b: Ball, cmd: Cmd, w: World) {
  const i = cmd.i ?? -1,
    item = b.bag[i];
  const turns = !!s.rules?.turns;
  if (!item || (cmd.item && cmd.item !== item) || !usable(b, item, turns, s.turn === b.id)) return;
  const t = T(s);
  const fizzle = (o: Vec) => s.events.push({ tick: s.tick, id: b.id, ev: { type: "fizzle", x: o.x, y: o.y, power: 1 } });
  const kit = !!b.kit,
    far = kit ? scaleOf(c) : 1;
  if (kit && phaseOf(item, b.kit) === "before" && TARGETED.includes(item)) {
    b.bag.splice(i, 1);
    if (b.armed) b.bag.push(b.armed);
    b.armed = item;
    return;
  }
  if (cmd.kind === "use") {
    if (TARGETED.includes(item)) return;
    if (item === "shield") {
      b.bag.splice(i, 1);
      b.shieldUntil = turns ? UNTIL_NEXT_TURN : t + SHIELD_S;
      if (turns) b.guard = 1;
      if (s.live) s.live.trails = s.live.trails.filter((k) => !k.pts.some((p) => hyp(p.x - b.x, p.y - b.y) < 6));
      b.events.push({ type: "shield", x: b.x, y: b.y, power: 1 });
    } else if (item === "brake") {
      b.bag.splice(i, 1);
      b.vx = b.vy = 0;
      b.events.push({ type: "stop", x: b.x, y: b.y, power: 1 });
    } else if (item === "jump") {
      b.bag.splice(i, 1);
      b.vz = 11;
      b.z = 0.02;
      b.events.push({ type: "launch", x: b.x, y: b.y, power: 0.6 });
    } else if (item === "mulligan") {
      const last = b.history.pop();
      if (!last) return;
      b.bag.splice(i, 1);
      Object.assign(b, { x: last.x, y: last.y, strokes: last.strokes, cupScale: last.cupScale });
      b.rest = { x: last.x, y: last.y };
      b.safe = { x: last.x, y: last.y };
      if (kit) {
        delete b.ride;
        b.slimed = false;
        if (last.ride) {
          b.ride = last.ride;
          Object.assign(b, carried(c.wild!, last.ride, t));
        } else if (stranded(w, b)) explode(b);
      }
      b.turnShots = 0;
      b.chill = false;
      b.events.push({ type: "warp", x: b.x, y: b.y, power: 1 });
    } else activate(b, i);
    return;
  }
  if (!TARGETED.includes(item) || !Number.isFinite(cmd.x) || !Number.isFinite(cmd.y)) return;
  const at = { x: cmd.x!, y: cmd.y! };
  const from = { x: b.x, y: b.y };
  const dir = unit(from, at) ?? { x: 1, y: 0 };
  const until = (rounds: number) => (turns ? UNTIL_NEXT_TURN : t + rounds * ROUND_S);
  const rounds = (n: number) => (turns && !kit ? { rounds: n } : {});
  const lasts = (k: keyof typeof LASTS) => (kit ? { most: LASTS[k] } : {});
  const spot = kit && (item === "mine" || item === "honey") ? ground(s, c, w, at) : {};
  if (!spot) return fizzle(at);
  const on = spot.on ? { on: spot.on } : {};
  if (item === "pad" || item === "bumper") {
    const uses = b.kit === 1 ? 1 : item === "pad" ? PAD.uses : PLACED_BUMPER.uses;
    const r = item === "pad" ? PAD.r * (kit ? Math.sqrt(far) : 1) : placedBumperR(uses);
    if (!placeable(s, c, w, b, at, r)) return fizzle(at);
    b.bag.splice(i, 1);
    for (let k = 0; k < s.patches.length; k++) if (s.patches[k].kind === item && s.patches[k].by === b.id) s.patches.splice(k--, 1);
    const n = item === "pad" ? PAD.rounds : PLACED_BUMPER.rounds;
    s.patches.push({
      kind: item,
      x: at.x,
      y: at.y,
      r,
      until: until(n),
      by: b.id,
      uses,
      ...lasts(item),
      ...(item === "pad" ? { dir } : {}),
      ...rounds(n),
    });
    s.events.push({ tick: s.tick, id: b.id, ev: { type: "place", x: at.x, y: at.y, power: 1 } });
    return;
  }
  b.bag.splice(i, 1);
  if (item === "laser") s.strikes.push({ x: at.x, y: at.y, t: t + 0.9, ...((b.kit ?? 0) >= 2 ? { by: b.id } : {}) });
  else if (item === "mine")
    s.mines.push({
      x: at.x,
      y: at.y,
      live: true,
      fixed: false,
      back: -1,
      laid: true,
      by: b.id,
      ...rounds(ROUNDS.mine),
      ...(kit && !turns ? { until: t + 90 } : {}),
      ...on,
    });
  else if (item === "honey") {
    s.patches.push({
      kind: "honey",
      x: at.x,
      y: at.y,
      r: 2.4 * far,
      until: until(ROUNDS.honey),
      by: b.id,
      ...rounds(ROUNDS.honey),
      ...lasts("honey"),
      ...on,
    });
    s.events.push({ tick: s.tick, id: b.id, ev: { type: "honey", x: at.x, y: at.y, power: 1 } });
  } else if (item === "freeze") {
    s.patches.push({
      kind: "ice",
      x: at.x,
      y: at.y,
      r: FREEZE_R * far,
      until: until(ROUNDS.ice),
      by: b.id,
      ...rounds(ROUNDS.ice),
      ...lasts("ice"),
    });
    s.events.push({ tick: s.tick, id: b.id, ev: { type: "freeze", x: at.x, y: at.y, power: 1 } });
    for (const o of s.balls)
      if (inPlay(o) && hyp(o.x - at.x, o.y - at.y) < FREEZE_R * far && !untouchable(c, o)) {
        o.chill = true;
        s.events.push({ tick: s.tick, id: o.id, ev: { type: "chill", x: o.x, y: o.y, power: 1 } });
      }
  } else if (item === "gust") {
    for (let k = 0; k < s.patches.length; k++) if (s.patches[k].kind === "wind") s.patches.splice(k--, 1);
    s.patches.push({
      kind: "wind",
      x: at.x,
      y: at.y,
      r: 0,
      dir,
      until: until(ROUNDS.wind),
      by: b.id,
      ...rounds(ROUNDS.wind),
      ...lasts("wind"),
      ...((b.kit ?? 0) >= 2 ? { shots: { [b.id]: 1 } } : {}),
    });
    if (s.live) blowFog(scene(s), c, from, dir, 30 * far);
    s.events.push({ tick: s.tick, id: b.id, ev: { type: "gust", x: b.x, y: b.y, power: 1 } });
  } else if (item === "shove" || item === "pickpocket") {
    const range = (item === "shove" ? SHOVE.range : PICKPOCKET.range) * far;
    const found = firstOnLine(s, b, from, dir, range);
    const reach = { x: from.x + dir.x * found.along, y: from.y + dir.y * found.along };
    const stopped = kit ? covered(s, w, from, reach) : null;
    const o = stopped ? null : found.ball,
      along = stopped ? hyp(stopped.x - from.x, stopped.y - from.y) : found.along;
    tracer(s, b, [from, { x: from.x + dir.x * along, y: from.y + dir.y * along }], item === "shove" ? 0.5 : 0.3);
    if (!o) return;
    if (shielded(o, t)) {
      s.events.push({ tick: s.tick, id: o.id, ev: { type: "reflect", x: o.x, y: o.y, power: 1 } });
      if (item === "shove" && !untouchable(c, b)) shoveBall(b, { x: -dir.x, y: -dir.y }, s, c);
      else if (item === "pickpocket") steal(s, o, b);
    } else if (untouchable(c, o)) fizzle(o);
    else if (item === "shove") shoveBall(o, dir, s, c);
    else if (!steal(s, b, o)) fizzle(o);
  } else if (item === "teleport") {
    const hit = onPath(s, b, dartPath(w, from, dir, TELEPORT.range));
    tracer(s, b, hit.pts, 1);
    const o = hit.ball;
    if (!o) return;
    if (shielded(o, t)) s.events.push({ tick: s.tick, id: o.id, ev: { type: "reflect", x: o.x, y: o.y, power: 1 } });
    else if (onPad(o)) fizzle(o);
    else {
      const mine = { x: b.x, y: b.y },
        theirs = { x: o.x, y: o.y };
      for (const [ball, to] of [
        [b, theirs],
        [o, mine],
      ] as const) {
        ball.x = to.x;
        ball.y = to.y;
        ball.rest = { ...to };
        ball.safe = { ...to };
        ball.history = [];
        s.events.push({ tick: s.tick, id: ball.id, ev: { type: "warp", x: to.x, y: to.y, power: 1 } });
      }
    }
  }
}

function startTurn(s: WorldState, b: Ball) {
  b.turnShots = 0;
  if (b.ended) b.ended = false;
  for (let i = 0; i < s.patches.length && !s.live; i++) {
    const pt = s.patches[i];
    if (pt.by !== b.id) continue;
    if (pt.rounds !== undefined && --pt.rounds > 0) continue;
    s.patches.splice(i--, 1);
  }
  for (let i = 0; i < s.mines.length; i++) {
    const m = s.mines[i];
    if (m.by === b.id && m.rounds !== undefined && --m.rounds <= 0) s.mines.splice(i--, 1);
  }
  if (b.era === 2) {
    if (b.guard === 1) b.guard = 2;
  } else if (b.shieldUntil >= UNTIL_NEXT_TURN) b.shieldUntil = 0;
  if (b.frozenUntil >= UNTIL_NEXT_TURN) b.frozenUntil = 0;
  if (b.stunUntil >= UNTIL_NEXT_TURN) b.stunUntil = 0;
}

function finishBall(s: WorldState, b: Ball, how: Done["how"], strokes: number) {
  s.done!.push({ id: b.id, strokes, bag: holding(b), how, tick: s.tick });
  s.balls.splice(s.balls.indexOf(b), 1);
}

const holding = (b: Ball): Power[] => [...b.bag, ...(b.armed ? [b.armed] : [])];
export const carryOf = (b: Ball) => (b.mode === "sunk" ? holding(b) : b.carry);

function startOver(b: Ball) {
  b.strokes = 0;
  b.bag = [...b.startBag];
  b.armed = null;
  b.history = [];
}

function drain(s: WorldState, b: Ball) {
  for (const ev of b.events) s.events.push({ tick: s.tick, id: b.id, ev, ...(ev.type === "sink" ? { strokes: b.strokes } : {}) });
  b.events.length = 0;
}

const moving = (b: Ball) => b.mode === "roll";
const inReach = (c: Course, b: Ball) => c.movers.some((m, i) => !b.live?.broken[i] && reaches(m, b, b.r));
export const quiet = (s: WorldState, c: Course) =>
  s.strikes.length === 0 &&
  s.missiles.length === 0 &&
  s.storms.length === 0 &&
  !stirring(scene(s), c) &&
  s.balls.every((b) => ((b.mode === "aim" && b.lipT === 0) || lingers(s, b)) && !inReach(c, b) && !restless(c, b));

function firstTickAt(t: number) {
  const n = Math.ceil(t * TPS);
  return (n - 1) * DT >= t ? n - 1 : n * DT < t ? n + 1 : n;
}
function nextTimer(s: WorldState) {
  let n = Number.MAX_SAFE_INTEGER;
  for (const t of s.boxBack) if (t > s.tick && t < n) n = t;
  for (const t of s.goneBack) if (t > s.tick && t < n) n = t;
  for (const m of s.mines) if (m.back > s.tick && m.back < n) n = m.back;
  if (s.live)
    for (const p of [...s.patches, ...s.mines]) {
      const end = firstTickAt(p.until ?? UNTIL_NEXT_TURN);
      if (end > s.tick && end < n) n = end;
    }
  return n;
}

function timers(s: WorldState, w: World) {
  for (let i = 0; i < s.boxes.length; i++) {
    if (s.boxes[i] && s.boxBack[i] < 0) s.boxBack[i] = s.tick + BOX_BACK;
    else if (s.boxes[i] && s.tick >= s.boxBack[i]) {
      s.boxes[i] = false;
      s.boxBack[i] = -1;
    }
  }
  for (let i = 0; i < s.gone.length && !s.live; i++) {
    if (s.gone[i] && s.goneBack[i] < 0) s.goneBack[i] = s.tick + BUMPER_BACK;
    else if (s.gone[i] && s.tick >= s.goneBack[i]) {
      s.gone[i] = false;
      s.goneBack[i] = -1;
    }
  }
  let melted = false;
  for (let i = 0; i < s.patches.length; i++)
    if (s.patches[i].until <= T(s)) {
      melted ||= s.patches[i].kind === "ice";
      s.patches.splice(i--, 1);
    }
  if (s.live) {
    if (melted) settle(s, w);
    for (const m of s.mines) if (m.until !== undefined && m.until <= T(s)) m.live = false;
  }
  for (let i = 0; i < s.mines.length; i++) {
    const m = s.mines[i];
    if (m.live) continue;
    if (!m.fixed || s.live) s.mines.splice(i--, 1);
    else if (m.back < 0) m.back = s.tick + MINE_BACK;
    else if (s.tick >= m.back) {
      m.live = true;
      m.back = -1;
    }
  }
}

const swaps = (b: Ball) => !!b.kit && b.shot === "teleport" && b.mode === "roll";
const rideOf = (k: Ride): Ride => ({ i: k.i, x: k.x, y: k.y });
function standing(s: WorldState, w: World, o: Ball): { at: Vec; ride?: Ride } {
  const wild = w.course.wild;
  if (o.ride) return { at: { x: o.x, y: o.y }, ride: { ...o.ride } };
  const g = groundUnder(w, o);
  if (HAZARDS.includes(g) || g === "poison") return { at: { ...o.rest } };
  const deck = wild && HAZARDS.includes(groundAt(w, o)) ? deckUnder(wild, o, T(s)) : null;
  return { at: { x: o.x, y: o.y }, ...(deck ? { ride: rideOf(deck) } : {}) };
}
function trade(s: WorldState, w: World, me: Ball, o: Ball) {
  const mine = { ...me.rest },
    theirs = standing(s, w, o);
  [me.home, o.home] = [o.home, me.home];
  [me.cp, o.cp] = [o.cp, me.cp];
  place(o, mine);
  place(me, theirs.at);
  if (theirs.ride) me.ride = theirs.ride;
  for (const b of [me, o]) {
    b.through = false;
    b.safe = { ...b.rest };
    b.history = [];
    b.knocked = true;
    b.tilt = { x: 0, y: 0 };
    w.course.portals.forEach((p, i) =>
      [p.a, p.b].forEach((e, k) => {
        if (hyp(e.x - b.x, e.y - b.y) < 1.1) b.portalLock = i * 2 + k;
      }),
    );
    s.events.push({ tick: s.tick, id: b.id, ev: { type: "warp", x: b.x, y: b.y, power: 1 } });
  }
  if (stranded(w, o)) explode(o);
}
function teleports(s: WorldState, w: World, a: Ball, b: Ball) {
  const [me, o] = swaps(a) && (!swaps(b) || hyp(a.vx, a.vy) >= hyp(b.vx, b.vy)) ? [a, b] : [b, a];
  if (shielded(o, T(s))) {
    me.shot = null;
    s.events.push({ tick: s.tick, id: o.id, ev: { type: "reflect", x: o.x, y: o.y, power: 1 } });
    return false;
  }
  trade(s, w, me, o);
  return true;
}

function collideBalls(s: WorldState, w: World) {
  if (!s.collide && !s.balls.some(swaps)) return;
  const c = w.course;
  const bs = s.balls;
  const markR = s.rules?.markR ?? 0;
  const marked = (o: Ball) => markR > 0 && o.mode === "aim" && hyp(o.x - c.cup.x, o.y - c.cup.y) < markR;
  for (let i = 0; i < bs.length; i++) {
    const a = bs[i];
    if (a.mode !== "aim" && a.mode !== "roll") continue;
    for (let j = i + 1; j < bs.length && (a.mode === "aim" || a.mode === "roll"); j++) {
      const b = bs[j];
      if (b.mode !== "aim" && b.mode !== "roll") continue;
      if (!moving(a) && !moving(b)) continue;
      const tele = swaps(a) || swaps(b);
      if (!tele && (marked(a) || marked(b))) continue;
      if ((a.mode === "aim" && onPad(a)) || (b.mode === "aim" && onPad(b))) continue;
      if (Math.abs(a.z - b.z) > 0.6) continue;
      if (!tele && ((a.through && a.mode === "roll") || (b.through && b.mode === "roll"))) continue;
      if (a.shot === "phase" || b.shot === "phase") continue;
      const dx = b.x - a.x,
        dy = b.y - a.y;
      const d = hyp(dx, dy);
      const R = a.r + b.r;
      if (tele && d < R + TELE_R * scaleOf(c) && teleports(s, w, a, b)) continue;
      if (d >= R || !s.collide) continue;
      const nx = d < 1e-9 ? 1 : dx / d,
        ny = d < 1e-9 ? 0 : dy / d;
      const ma = a.r * a.r,
        mb = b.r * b.r,
        m = ma + mb;
      const over = R - d;
      const safe = [byTheCup(c, a) || onPad(a), byTheCup(c, b) || onPad(b)];
      a.x -= nx * over * (mb / m);
      a.y -= ny * over * (mb / m);
      b.x += nx * over * (ma / m);
      b.y += ny * over * (ma / m);
      const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (vn >= 0) continue;
      if (s.live) passSlime(s, a, b);
      const hot = (o: Ball) => !!o.kit && o.mode === "roll" && (o.shot === "rocket" || !!o.flown);
      if ((-vn >= RAM.speed || (-vn > HOT && (hot(a) || hot(b)))) && rams(s, a, b, safe, hot(a) ? a : hot(b) ? b : undefined)) continue;
      const imp = (-(1 + 0.9) * vn) / (1 / ma + 1 / mb);
      a.vx -= (imp / ma) * nx;
      a.vy -= (imp / ma) * ny;
      b.vx += (imp / mb) * nx;
      b.vy += (imp / mb) * ny;
      if (-vn >= STEAL_SPEED) steal(s, a.mode === "aim" ? b : a, a.mode === "aim" ? a : b.mode === "aim" ? b : null);
      for (const o of [a, b]) if (o.mode === "aim") knock(o);
      s.events.push({ tick: s.tick, id: a.id, ev: { type: "clack", x: a.x + nx * a.r, y: a.y + ny * a.r, power: Math.min(1, -vn / 32) } });
    }
  }
}

const HOT = 2;
function passSlime(s: WorldState, a: Ball, b: Ball) {
  if (!!a.slimed === !!b.slimed) return;
  const [from, to] = a.slimed ? [a, b] : [b, a];
  if (shielded(to, T(s))) return;
  from.slimed = false;
  to.slimed = true;
  s.events.push({ tick: s.tick, id: to.id, ev: { type: "slime", x: to.x, y: to.y, power: 1 } });
}

const SPOT_RINGS = [0, 1, 2, 3];
const CLOSE_RINGS = [0, 0.5];
const SPOT_WAYS = 8;
function clearSpot(s: WorldState, w: World, b: Ball) {
  const free = (p: Vec) => s.balls.every((o) => o === b || !inPlay(o) || hyp(o.x - p.x, o.y - p.y) > o.r + b.r + 0.1);
  for (const r of s.live ? CLOSE_RINGS : SPOT_RINGS)
    for (let k = 0; k < (r ? SPOT_WAYS : 1); k++) {
      const a = (k / SPOT_WAYS) * DTWO_PI;
      const p = { x: b.x + dcos(a) * r, y: b.y + dsin(a) * r };
      if (!free(p) || (r > 0 && !standable(w, p))) continue;
      b.x = p.x;
      b.y = p.y;
      b.rest = { ...p };
      return;
    }
}

function rams(s: WorldState, a: Ball, b: Ball, safe: boolean[], hot?: Ball) {
  const first = hot ? hot === a : hyp(a.vx, a.vy) >= hyp(b.vx, b.vy);
  const [hitter, victim] = first ? [a, b] : [b, a];
  if (!victim.home || victim.t < victim.shieldUntil || safe[first ? 1 : 0]) return false;
  const keep = (hitter.kit ?? 0) < 2 ? RAM.keep : RAM.kinderKeep;
  hitter.vx *= keep;
  hitter.vy *= keep;
  if ((victim.kit ?? 0) < 2) steal(s, hitter, victim);
  explode(victim);
  spare(victim);
  s.events.push({ tick: s.tick, id: hitter.id, ev: { type: "clack", x: victim.x, y: victim.y, power: 1 } });
  return true;
}

function steal(s: WorldState, thief: Ball, from: Ball | null) {
  if (!from || !from.bag.length || thief.bag.length >= BAG_SIZE || shielded(from, T(s)) || onPad(from)) return false;
  const i = Math.floor(rng(s.seed * 131 + s.tick * 31)() * from.bag.length);
  const [item] = from.bag.splice(i, 1);
  thief.bag.push(item);
  s.events.push({ tick: s.tick, id: thief.id, ev: { type: "steal", x: from.x, y: from.y, power: 1, item } });
  s.events.push({ tick: s.tick, id: from.id, ev: { type: "robbed", x: from.x, y: from.y, power: 1, item } });
  return true;
}

export function stepWorld(s: WorldState, w: World) {
  const c = w.course;
  const booms: Ev[] = [];
  if (s.live) {
    rideAlong(scene(s), c);
    beforeBalls(scene(s), w, say(s));
  } else landStrikes(c, (s.tick + 1) * DT, s.balls, s.strikes, s.gone, s.mines, booms);
  for (const ev of booms) s.events.push({ tick: s.tick, id: "", ev });
  stepStorms(s, c);
  stepMissiles(s, c);
  for (const b of s.balls) {
    const wasOut = b.mode === "out";
    b.t = s.tick * DT;
    stepBall(b, w, DT);
    if (b.mode === "aim") b.modeT = 0;
    if (b.through && b.mode !== "roll") b.through = false;
    if (wasOut && b.mode === "aim" && b.home) clearSpot(s, w, b);
  }
  if (s.live) goOff(scene(s), c, say(s));
  collideBalls(s, w);
  if (s.live) {
    afterBalls(scene(s), w, say(s), (b) => scouted(s, c, b as Ball));
    wearOut(s, w);
  }
  s.tick++;
  for (const b of [...s.balls]) {
    drain(s, b);
    if (s.rules) {
      if (b.mode === "sunk" && b.modeT > SINK_RESPAWN && !lingers(s, b)) finishBall(s, b, "sunk", b.strokes);
      else if (b.mode === "aim" && b.strokes >= s.rules.cap) finishBall(s, b, "picked", s.rules.cap);
      continue;
    }
    if (b.mode === "sunk" && b.modeT > SINK_RESPAWN) {
      b.holes++;
      b.strokes = 0;
      b.carry = holding(b);
      place(b, freeTee(s, c, b.color));
      if (!c.open) startOver(b);
      s.events.push({ tick: s.tick, id: b.id, ev: { type: "spawn", x: b.x, y: b.y, power: 1 } });
    }
  }
  timers(s, w);
}

function scouted(s: WorldState, c: Course, b: Ball) {
  if (b.bag.length >= BAG_SIZE) return;
  const item = drawItem(b, c, rng(s.seed * 61 + s.tick * 17 + b.seed));
  b.bag.push(item);
  s.events.push({ tick: s.tick, id: b.id, ev: { type: "box", x: b.x, y: b.y, power: 1, item } });
}

function stepStorms(s: WorldState, c: Course) {
  const t = (s.tick + 1) * DT;
  for (let k = 0; k < s.storms.length; k++) {
    const st = s.storms[k];
    while (t >= st.next && st.next < st.until) {
      const r = rng(s.seed * 7919 + Math.round(st.next * 240) * 31 + Math.round(st.x * 13));
      const a = r() * DTWO_PI,
        d = Math.sqrt(r()) * st.r;
      const bolt = { x: st.x + dcos(a) * d, y: st.y + dsin(a) * d };
      s.events.push({ tick: s.tick, id: "", ev: { type: "bolt", x: bolt.x, y: bolt.y, power: 1 } });
      for (const o of s.balls)
        if (inPlay(o) && o.z < 1 && hyp(o.x - bolt.x, o.y - bolt.y) < STORM.bolt) hit(c, o, bolt, STORM.hit, STORM.stun, t);
      st.next += STORM.every;
    }
    if (t >= st.until) s.storms.splice(k--, 1);
  }
}

function stepMissiles(s: WorldState, c: Course) {
  const t = (s.tick + 1) * DT;
  for (let k = 0; k < s.missiles.length; k++) {
    const m = s.missiles[k];
    const target = s.balls.find((b) => b.id === m.target);
    if (!target || !inPlay(target) || t >= m.until) {
      s.events.push({ tick: s.tick, id: "", ev: { type: "fizzle", x: m.x, y: m.y, power: 1 } });
      s.missiles.splice(k--, 1);
      continue;
    }
    const dx = target.x - m.x,
      dy = target.y - m.y,
      d = hyp(dx, dy) || 1;
    const turn = Math.min(1, MISSILE.turn * DT);
    m.vx += ((dx / d) * MISSILE.speed - m.vx) * turn;
    m.vy += ((dy / d) * MISSILE.speed - m.vy) * turn;
    const sp = hyp(m.vx, m.vy) || 1;
    m.vx = (m.vx / sp) * MISSILE.speed;
    m.vy = (m.vy / sp) * MISSILE.speed;
    m.x += m.vx * DT;
    m.y += m.vy * DT;
    if (hyp(target.x - m.x, target.y - m.y) < target.r + 0.5) {
      const from = { x: target.x - m.vx / MISSILE.speed, y: target.y - m.vy / MISSILE.speed };
      const ok = target.home ? boom(c, target, from.x, from.y, MISSILE.hit) : hit(c, target, from, MISSILE.hit, 1, t);
      s.events.push({ tick: s.tick, id: target.id, ev: { type: ok ? "mine" : "fizzle", x: m.x, y: m.y, power: 1 } });
      s.missiles.splice(k--, 1);
    }
  }
}

export function advance(s: WorldState, w: World, to: number, cmds: readonly Cmd[]) {
  const c = w.course;
  let ci = 0;
  while (ci < cmds.length && cmds[ci].tick < s.tick) ci++;
  while (s.tick < to) {
    while (ci < cmds.length && cmds[ci].tick === s.tick) applyCmd(s, c, cmds[ci++], w);
    if (quiet(s, c)) {
      const next = Math.min(to, ci < cmds.length ? cmds[ci].tick : to, nextTimer(s));
      if (next > s.tick) {
        s.tick = next;
        for (const b of s.balls) {
          b.t = (next - 1) * DT + DT;
          carry(c, b);
        }
        if (s.live) rideAlong(scene(s), c);
        timers(s, w);
        continue;
      }
    }
    stepWorld(s, w);
  }
}

export type Packed = Omit<WorldState, "balls" | "events"> & {
  balls: Omit<Ball, "boxes" | "gone" | "mines" | "strikes" | "patches" | "events" | "live">[];
};
export function pack(s: WorldState): Packed {
  return {
    tick: s.tick,
    seed: s.seed,
    collide: s.collide,
    boxes: [...s.boxes],
    boxBack: [...s.boxBack],
    gone: [...s.gone],
    goneBack: [...s.goneBack],
    mines: s.mines.map((m) => ({ ...m })),
    strikes: s.strikes.map((m) => ({ ...m })),
    patches: s.patches.map((m) => (m.shots || m.on ? structuredClone(m) : { ...m })),
    missiles: s.missiles.map((m) => ({ ...m })),
    storms: s.storms.map((m) => ({ ...m })),
    ...(s.rules ? { rules: { ...s.rules }, turn: s.turn ?? null, done: (s.done ?? []).map((d) => ({ ...d, bag: [...d.bag] })) } : {}),
    ...(s.live ? { live: copyLive(s.live) } : {}),
    balls: s.balls.map(({ boxes: _b, gone: _g, mines: _m, strikes: _s, patches: _p, events: _e, live: _l, ...rest }) =>
      structuredClone(rest),
    ),
  };
}
export function unpack(p: Packed): WorldState {
  const s: WorldState = {
    tick: p.tick,
    seed: p.seed,
    collide: p.collide,
    boxes: [...p.boxes],
    boxBack: [...p.boxBack],
    gone: [...p.gone],
    goneBack: [...p.goneBack],
    mines: p.mines.map((m) => ({ ...m })),
    strikes: p.strikes.map((m) => ({ ...m })),
    patches: structuredClone(p.patches ?? []),
    missiles: (p.missiles ?? []).map((m) => ({ ...m })),
    storms: (p.storms ?? []).map((m) => ({ ...m })),
    ...(p.rules ? { rules: { ...p.rules }, turn: p.turn ?? null, done: (p.done ?? []).map((d) => ({ ...d, bag: [...d.bag] })) } : {}),
    ...(p.live ? { live: copyLive(p.live) } : {}),
    balls: [],
    events: [],
  };
  for (const raw of p.balls) {
    const b = structuredClone(raw) as Ball;
    b.events = [];
    b.shieldUntil ??= 0;
    b.frozenUntil ??= 0;
    b.stunUntil ??= 0;
    b.blindUntil ??= 0;
    b.coffeeUntil ??= 0;
    b.rattled ??= false;
    b.startBag ??= [];
    b.carry ??= null;
    b.knocked ??= false;
    b.knockFree ??= false;
    b.safe ??= { x: b.rest.x, y: b.rest.y };
    b.lucky ??= false;
    link(s, b);
    s.balls.push(b);
  }
  return s;
}

export type Pending = Cmd & { acked?: boolean; at?: number };
export function withPending(server: readonly Cmd[], pending: readonly Pending[], baseTick: number) {
  const seen = (p: Pending) => server.some((c) => c.by === p.by && c.seq === p.seq);
  const still = pending
    .filter((p) => !seen(p) && !(p.acked && p.tick < baseTick))
    .map((p) => (p.tick < baseTick ? { ...p, tick: baseTick } : p));
  return { pending: still, cmds: [...server, ...still].sort(cmdOrder) };
}

export function fingerprint(s: WorldState) {
  let h = 2166136261;
  const mix = (n: number) => {
    const f = new Float64Array([n]);
    const u = new Uint32Array(f.buffer);
    h = Math.imul(h ^ u[0], 16777619);
    h = Math.imul(h ^ u[1], 16777619);
  };
  mix(s.tick);
  for (const b of s.balls)
    for (const n of [
      b.x,
      b.y,
      b.vx,
      b.vy,
      b.z,
      b.vz,
      b.strokes,
      b.holes,
      b.r,
      b.bag.length,
      b.frozenUntil,
      b.stunUntil,
      b.shieldUntil,
      b.rattled ? 1 : 0,
    ])
      mix(n);
  for (const b of s.balls) if (b.era === 2) for (const n of [b.chill ? 1 : 0, b.turnShots ?? 0, b.guard ?? 0]) mix(n);
  for (const m of s.patches)
    if (m.uses !== undefined || m.rounds !== undefined) for (const n of [m.uses ?? -1, m.rounds ?? -1, m.r]) mix(n);
  for (const m of s.missiles) for (const n of [m.x, m.y]) mix(n);
  for (const m of s.storms) mix(m.next);
  for (const m of s.patches) mix(m.until);
  for (const x of s.boxes) mix(x ? 1 : 0);
  for (const x of s.gone) mix(x ? 1 : 0);
  for (const m of s.mines) mix(m.live ? m.x : -m.x);
  for (const d of s.done ?? []) for (const n of [d.strokes, d.tick, d.bag.length]) mix(n);
  if (s.live) {
    const text = JSON.stringify([
      s.live,
      s.balls.map((b) => [b.home, b.cp, b.mode, b.ride, b.gust, b.slimed, b.adrift, b.armed, b.shot, ...(b.spared ? [1] : [])]),
    ]);
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  }
  return h >>> 0;
}

export const compileWorld = compile;
export const aimVec = (a: number) => ({ x: dcos(a), y: dsin(a) });
