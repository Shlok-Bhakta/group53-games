import { datan2, dcos, dpow, dsin, DTWO_PI, hyp } from "./dmath";
import {
  carried,
  deckOf,
  deckUnder,
  drowns,
  KEG,
  lane,
  roadClock,
  roadPace,
  roadUser,
  surging,
  topSpeed,
  type Cannon,
  type Leg,
  type Live,
  type Platform,
  type Ride,
  type Traffic,
  type Wild,
} from "./wild";

export type Vec = { x: number; y: number };
export type Theme = "hills" | "desert" | "ice" | "volcano" | "arcade" | "orbit" | "server" | "zen" | "forest" | "swamp" | "city" | "candy";

export type Ground =
  | "green"
  | "fringe"
  | "rough"
  | "dune"
  | "sand"
  | "quicksand"
  | "snow"
  | "powder"
  | "ice"
  | "bridge"
  | "stone"
  | "honey"
  | "packed"
  | "road"
  | "poison"
  | "water"
  | "lava"
  | "void"
  | "coolant"
  | "oob";
export const HAZARDS: Ground[] = ["water", "lava", "void", "coolant", "oob"];
export const DECEL: Record<Ground, number> = {
  green: 4.6,
  fringe: 6,
  bridge: 5,
  stone: 5.4,
  rough: 11,
  dune: 12,
  snow: 9.5,
  powder: 8,
  sand: 19,
  quicksand: 34,
  honey: 30,
  packed: 2.6,
  road: 3.8,
  poison: 9,
  ice: 0.9,
  water: 0,
  lava: 0,
  void: 0,
  coolant: 0,
  oob: 0,
};

export type Zone =
  | { kind: Ground; poly: Vec[] }
  | { kind: "slope"; poly: Vec[]; dir: Vec; strength: number }
  | { kind: "mound"; poly: Vec[]; center: Vec; to?: Vec; radius: number; strength: number }
  | { kind: "boost"; poly: Vec[]; dir: Vec; strength: number }
  | { kind: "ramp"; poly: Vec[]; dir: Vec; lift: number }
  | { kind: "conveyor"; poly: Vec[]; dir: Vec; speed: number }
  | { kind: "wind"; poly: Vec[]; dir: Vec; strength: number };

export type Patch = {
  kind: "ice" | "honey" | "wind" | "pad" | "bumper";
  x: number;
  y: number;
  r: number;
  until: number;
  by?: string;
  rounds?: number;
  uses?: number;
  dir?: Vec;
  most?: number;
  shots?: Record<string, number>;
  on?: Ride;
};

export type WallStyle =
  "rim" | "wood" | "stone" | "hedge" | "adobe" | "ice" | "obsidian" | "neon" | "metal" | "rack" | "timber" | "fence" | "rail";
export type Wall = { pts: Vec[]; w: number; h: number; style: WallStyle; bounce?: number; closed?: boolean };
export type BlockStyle = "mill" | "roof" | "mesa" | "rock" | "cabin" | "pillar" | "rack" | "crate" | "pagoda" | "ice";
export type Block = { poly: Vec[]; h: number; style: BlockStyle; roof?: boolean };
export type PropKind =
  | "tree"
  | "pine"
  | "palm"
  | "cactus"
  | "rock"
  | "bush"
  | "flowers"
  | "snowman"
  | "lamp"
  | "lantern"
  | "crystal"
  | "cherry"
  | "maple"
  | "asteroid"
  | "beacon"
  | "tuft"
  | "skull"
  | "vent"
  | "fern";
export type Prop = { kind: PropKind; at: Vec; r: number; h: number; solid?: boolean; seed?: number };
export type Bumper = { at: Vec; r: number; kick: number };
export type Mover =
  | { kind: "windmill"; hub: Vec; L: number; arms: number; omega: number; mouth: [Vec, Vec]; height: number }
  | { kind: "spinner"; at: Vec; L: number; arms: number; omega: number; w: number }
  | { kind: "slider"; a: Vec; b: Vec; size: Vec; period: number; phase?: number }
  | { kind: "sweeper"; at: Vec; dir: Vec; L: number; arc: number; period: number; phase?: number; w: number }
  | { kind: "door"; a: Vec; b: Vec; period: number; shut: number; phase?: number };
export type Area = { poly: Vec[]; theme: Theme; surface?: Ground; fade?: [Vec, Vec] };
export type Portal = { a: Vec; b: Vec; oneWay?: boolean; hue?: number };
export type Well = { at: Vec; r: number; strength: number };

export type Course = {
  id: string;
  name: string;
  course: string;
  theme: Theme;
  par: number;
  open?: boolean;
  w: number;
  h: number;
  tee: Vec;
  cup: Vec;
  cups?: Vec[];
  tees?: Vec[];
  off: Ground;
  surface?: Ground;
  greens: { poly: Vec[]; rim?: boolean }[];
  zones: Zone[];
  walls: Wall[];
  blocks: Block[];
  props: Prop[];
  bumpers: Bumper[];
  movers: Mover[];
  portals: Portal[];
  wells: Well[];
  lamps: Vec[];
  boxes: Vec[];
  mines?: Vec[];
  powers?: Power[];
  line?: Leg[];
  gates?: [Vec, Vec][];
  turned?: number;
  wind?: Wind;
  checkpoints?: Vec[];
  areas?: Area[];
  wild?: Wild;
};
export type Wind = { dir: Vec; strength: number };
const WIND_ON_GROUND = 0.1;
const PLACED_WIND_ON_GROUND = 0.2;
export const gustShape = (dir: Vec, t: number) => 0.65 + 0.35 * dsin(t * 1.4 + dir.x * 3 + dir.y);
const gustOf = (wind: Wind, t: number) => wind.strength * gustShape(wind.dir, t);

export const BALL_R = 0.38;
export const CUP_R = 0.72;
export const MAX_SPEED = 32;
export const GRAVITY = 30;
export const DT = 1 / 240;
const PLUG: Partial<Record<Ground, number>> = { sand: 0.4, snow: 0.3 };
export const plugOf = (g: Ground) => PLUG[g];
export const MAX_STROKES = 10;
const TOUCHING = 0.15;

export type Power =
  | "rocket"
  | "ghost"
  | "magnet"
  | "brake"
  | "mulligan"
  | "bigcup"
  | "jump"
  | "bouncy"
  | "spring"
  | "cart"
  | "jumbo"
  | "smoke"
  | "laser"
  | "mine"
  | "railgun"
  | "missile"
  | "horn"
  | "pistol"
  | "elephant"
  | "coffee"
  | "shield"
  | "freeze"
  | "flash"
  | "storm"
  | "honey"
  | "swap"
  | "phase"
  | "shove"
  | "teleport"
  | "pickpocket"
  | "gust"
  | "pad"
  | "bumper";
export const SOLO_POWERS: Power[] = [
  "rocket",
  "ghost",
  "magnet",
  "brake",
  "mulligan",
  "bigcup",
  "jump",
  "bouncy",
  "spring",
  "jumbo",
  "laser",
  "mine",
  "railgun",
];
export const LEGACY_POWERS: Power[] = [...SOLO_POWERS, "missile", "pistol", "shield", "freeze", "storm", "honey", "swap"];
export const POWERS: Power[] = [
  "rocket",
  "phase",
  "magnet",
  "brake",
  "jump",
  "mulligan",
  "jumbo",
  "laser",
  "mine",
  "shove",
  "teleport",
  "pickpocket",
  "gust",
  "honey",
  "freeze",
  "shield",
  "pad",
  "bumper",
];
export type Rarity = 0 | 1 | 2 | 3;
export const RARITY: Partial<Record<Power, Rarity>> = {
  brake: 0,
  jump: 0,
  rocket: 0,
  honey: 0,
  shove: 0,
  bumper: 0,
  magnet: 1,
  jumbo: 1,
  pad: 1,
  mine: 1,
  freeze: 1,
  pickpocket: 1,
  mulligan: 2,
  laser: 2,
  shield: 2,
  gust: 2,
  phase: 3,
  teleport: 3,
};
export const rarityOf = (p: Power): Rarity => RARITY[p] ?? 0;
const TIER_ODDS = [50, 30, 15, 5];
const BEHIND_ODDS = [25, 35, 25, 15];
const SELF_HELP: Power[] = ["rocket", "phase", "magnet", "jumbo", "brake", "jump", "mulligan", "shield"];
const LEANING = 0.7;
export type Phase = "before" | "rolling" | "after" | "both" | "any";
export const PHASES: Partial<Record<Power, Phase>> = {
  rocket: "before",
  phase: "before",
  jumbo: "before",
  magnet: "before",
  brake: "rolling",
  jump: "rolling",
  mulligan: "after",
  laser: "both",
  mine: "both",
  shove: "both",
  teleport: "both",
  pickpocket: "both",
  gust: "both",
  honey: "both",
  freeze: "both",
  pad: "both",
  bumper: "both",
  shield: "any",
};
const SUCCESSOR: Partial<Record<Power, Power>> = {
  ghost: "phase",
  bigcup: "magnet",
  spring: "jump",
  bouncy: "rocket",
  pistol: "shove",
  elephant: "shove",
  swap: "teleport",
  railgun: "laser",
  missile: "laser",
  storm: "laser",
  cart: "rocket",
  smoke: "phase",
  coffee: "brake",
  horn: "gust",
  flash: "freeze",
};
export const currentItems = (bag: Power[]) => bag.map((p) => (POWERS.includes(p) ? p : (SUCCESSOR[p] ?? "rocket")));
export const AFTER: Power[] = POWERS.filter((p) => PHASES[p] === "after" || PHASES[p] === "both");
const CATCH_UP: Power[] = [
  "rocket",
  "jump",
  "magnet",
  "bigcup",
  "mulligan",
  "missile",
  "swap",
  "laser",
  "storm",
  "freeze",
  "railgun",
  "pistol",
];
const LUCKY = 0.7;
export const BAG_SIZE = 3;
export const INSTANT: Power[] = ["mulligan", "bigcup", "coffee", "shield", "missile", "horn", "flash", "swap"];
const WORLD_ONLY_TARGETED: Power[] = ["storm", "pistol", "elephant"];
export const TARGETED: Power[] = [
  "laser",
  "mine",
  "railgun",
  "freeze",
  "storm",
  "pistol",
  "elephant",
  "honey",
  "shove",
  "teleport",
  "pickpocket",
  "gust",
  "pad",
  "bumper",
];
export const SHIELD_S = 7;
export const COFFEE_S = 12;
export const FREEZE_S = 4;
export const ICE_S = 15;
export const HONEY_S = 40;
export const BLIND_S = 3.5;
export const JUMBO = 2.2;
export const CHILL = 0.7;
export const DEEP_CHILL = 0.45;
const chillOf = (kit = 0) => (kit === 1 ? DEEP_CHILL : CHILL);
export const SLIMED = 0.7;
export const PAD = { r: 1.1, speed: 24, uses: 3, rounds: 3 };
export const PLACED_BUMPER = { uses: 3, rounds: 3, kick: 6 };
export const placedBumperR = (uses: number) => 0.5 + 0.2 * uses;
export const GUST = 6;
export const PAD_SAFE_R = 2.5;

export type Ev =
  | {
      type:
        | "hit"
        | "bounce"
        | "bump"
        | "splash"
        | "sink"
        | "launch"
        | "land"
        | "warp"
        | "lip"
        | "stop"
        | "clack"
        | "spawn"
        | "horn"
        | "flash"
        | "freeze"
        | "bolt"
        | "shield"
        | "coffee"
        | "honey"
        | "missile"
        | "stun"
        | "fizzle"
        | "checkpoint"
        | "pop"
        | "reflect"
        | "gust"
        | "place"
        | "shove"
        | "chill"
        | "slime"
        | "float"
        | "burst"
        | "roar"
        | "light"
        | "surge"
        | "fuse"
        | "drop"
        | "refund"
        | "hitch";
      x: number;
      y: number;
      power: number;
    }
  | { type: "box" | "steal" | "robbed"; x: number; y: number; power: number; item: Power }
  | { type: "boom" | "smash" | "mine"; x: number; y: number; power: number }
  | { type: "rail" | "tracer"; x: number; y: number; x2: number; y2: number; power: number };

type Seg = { a: Vec; b: Vec; r: number; h: number; bounce: number; rim: boolean };
export type World = { course: Course; segs: Seg[]; cells: Map<number, Seg[]>; ground: Int8Array; gw: number; gh: number };
const GROUNDS = Object.keys(DECEL) as Ground[];
const EDGE = -1;
const UNSEEN = -2;
const FINE = 2;

const CELL = 4;
const cellKey = (i: number, j: number) => i * 4096 + j;
export function nearSegs(world: World, x: number, y: number): Seg[] {
  return world.cells.get(cellKey(Math.floor(x / CELL), Math.floor(y / CELL))) ?? [];
}

type Snapshot = { x: number; y: number; strokes: number; bag: Power[]; boxes: boolean[]; cupScale: number; ride?: Ride };
export type Sim = {
  t: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  z: number;
  vz: number;
  mode: "aim" | "roll" | "sunk" | "out";
  modeT: number;
  rollT: number;
  strokes: number;
  rest: Vec;
  cupScale: number;
  armed: Power | null;
  shot: Power | null;
  bag: Power[];
  boxes: boolean[];
  portalLock: number;
  onRamp: boolean;
  ramp: number;
  lipT: number;
  r: number;
  cartT: number;
  gone: boolean[];
  mines: { x: number; y: number; live: boolean; laid?: boolean; by?: string }[];
  strikes: { x: number; y: number; t: number; by?: string }[];
  outGround: Ground | null;
  history: Snapshot[];
  events: Ev[];
  seed: number;
  multi: boolean;
  shieldUntil: number;
  frozenUntil: number;
  stunUntil: number;
  blindUntil: number;
  coffeeUntil: number;
  rattled: boolean;
  patches: Patch[];
  knocked: boolean;
  knockFree: boolean;
  safe: Vec;
  tilt?: Vec;
  lucky: boolean;
  home?: Vec;
  cp?: number;
  through?: boolean;
  pops?: number;
  era?: number;
  chill?: boolean;
  last?: boolean;
  ride?: Ride;
  id?: string;
  kit?: number;
  live?: Live;
  slimed?: boolean;
  spared?: boolean;
  gust?: Vec;
  flown?: boolean;
  adrift?: number;
  warps?: number;
  scout?: boolean;
  off?: number;
};

export const v = (x: number, y: number): Vec => ({ x, y });
export const len = hyp;

export function inPoly(p: Vec, poly: Vec[]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i],
      b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export function closest(p: Vec, a: Vec, b: Vec): Vec {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return { x: a.x + dx * t, y: a.y + dy * t };
}

export function edges(poly: Vec[], closed = true): [Vec, Vec][] {
  const out: [Vec, Vec][] = [];
  for (let i = 0; i < poly.length - (closed ? 0 : 1); i++) out.push([poly[i], poly[(i + 1) % poly.length]]);
  return out;
}

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function compile(course: Course): World {
  const segs: Seg[] = [];
  for (const g of course.greens) {
    if (g.rim === false) continue;
    for (const [a, b] of edges(g.poly)) segs.push({ a, b, r: 0.2, h: 0.6, bounce: 0.7, rim: true });
  }
  for (const w of course.walls)
    for (const [a, b] of edges(w.pts, !!w.closed)) segs.push({ a, b, r: w.w / 2, h: w.h, bounce: w.bounce ?? 0.72, rim: false });
  for (const bl of course.blocks) {
    if (bl.roof) continue;
    for (const [a, b] of edges(bl.poly)) segs.push({ a, b, r: 0.04, h: bl.h, bounce: 0.6, rim: false });
  }
  if (!HAZARDS.includes(course.off)) {
    const m = 0.2;
    const box = [v(m, m), v(course.w - m, m), v(course.w - m, course.h - m), v(m, course.h - m)];
    for (const [a, b] of edges(box)) segs.push({ a, b, r: 0.2, h: 99, bounce: 0.6, rim: true });
  }
  const cells = new Map<number, Seg[]>();
  for (const s of segs) {
    const pad = s.r + BALL_R + 0.5;
    const i0 = Math.floor((Math.min(s.a.x, s.b.x) - pad) / CELL) - 1,
      i1 = Math.floor((Math.max(s.a.x, s.b.x) + pad) / CELL) + 1;
    const j0 = Math.floor((Math.min(s.a.y, s.b.y) - pad) / CELL) - 1,
      j1 = Math.floor((Math.max(s.a.y, s.b.y) + pad) / CELL) + 1;
    for (let i = Math.max(-1, i0); i <= i1; i++)
      for (let j = Math.max(-1, j0); j <= j1; j++) {
        const cx = (i + 0.5) * CELL,
          cy = (j + 0.5) * CELL;
        const q = closest({ x: cx, y: cy }, s.a, s.b);
        if (hyp(q.x - cx, q.y - cy) > CELL * 1.5 + pad) continue;
        const k = cellKey(i, j);
        const list = cells.get(k);
        if (list) list.push(s);
        else cells.set(k, [s]);
      }
  }
  const gw = Math.max(1, Math.ceil(course.w * FINE)),
    gh = Math.max(1, Math.ceil(course.h * FINE));
  const ground = new Int8Array(gw * gh).fill(UNSEEN);
  const outline = (poly: Vec[]) => {
    for (const [a, b] of edges(poly)) {
      const n = Math.max(1, Math.ceil(hyp(b.x - a.x, b.y - a.y) * FINE * 2));
      for (let k = 0; k <= n; k++) {
        const x = Math.floor((a.x + ((b.x - a.x) * k) / n) * FINE),
          y = Math.floor((a.y + ((b.y - a.y) * k) / n) * FINE);
        for (let j = Math.max(0, y - 1); j <= Math.min(gh - 1, y + 1); j++)
          for (let i = Math.max(0, x - 1); i <= Math.min(gw - 1, x + 1); i++) ground[j * gw + i] = EDGE;
      }
    }
  };
  for (const z of course.zones) if (z.kind in DECEL) outline(z.poly);
  for (const g of course.greens) outline(g.poly);
  return { course, segs, cells, ground, gw, gh };
}

export function groundAt(world: World, p: Vec): Ground {
  const i = Math.floor(p.x * FINE),
    j = Math.floor(p.y * FINE);
  if (!(i >= 0 && j >= 0 && i < world.gw && j < world.gh)) return groundOf(world.course, p);
  const k = j * world.gw + i,
    known = world.ground[k];
  if (known >= 0) return GROUNDS[known];
  const g = groundOf(world.course, p);
  if (known === UNSEEN) world.ground[k] = GROUNDS.indexOf(g);
  return g;
}

function groundOf(c: Course, p: Vec): Ground {
  for (let i = c.zones.length - 1; i >= 0; i--) {
    const z = c.zones[i];
    if (z.kind in DECEL && inPoly(p, z.poly)) return z.kind as Ground;
  }
  let inside = false;
  for (const g of c.greens) if (inPoly(p, g.poly)) inside = !inside;
  return inside ? (c.surface ?? "green") : c.off;
}

const UNFREEZING: Ground[] = ["void", "oob"];
const TRACE_R = 0.5;
const onTrace = (sim: Sim, p: Vec) =>
  sim.live!.trails.some((tr) => tr.by !== sim.id && tr.pts.some((a, i) => i > 0 && lineGap(p, tr.pts[i - 1], a) < TRACE_R));
export function groundUnder(world: World, sim: Sim, p: Vec = sim): Ground {
  let g = groundAt(world, p);
  const wild = world.course.wild;
  if (wild?.surge && surging(sim.live, sim.t) && !HAZARDS.includes(g) && wild.surge.some((poly) => inPoly(p, poly))) return "lava";
  if (wild) {
    if (HAZARDS.includes(g)) {
      if (wild.platforms.length && deckUnder(wild, p, sim.t)) g = "bridge";
    } else for (const td of wild.tides) if (drowns(td, sim.t) && inPoly(p, td.poly)) g = td.ground;
  }
  for (const pt of sim.patches) {
    if (sim.t >= pt.until || hyp(p.x - pt.x, p.y - pt.y) >= pt.r) continue;
    if (pt.kind === "ice" && (g === "water" || g === "coolant")) g = "ice";
    else if (pt.kind === "ice" && sim.kit && !UNFREEZING.includes(g)) g = g === "lava" ? "stone" : "ice";
    else if (pt.kind === "honey" && !HAZARDS.includes(g)) g = "honey";
  }
  if (wild?.trace && sim.live && !HAZARDS.includes(g) && DECEL[g] > DECEL.road && onTrace(sim, p)) return "road";
  return g;
}

export type MoverPose =
  | { kind: "windmill"; angle: number; closed: boolean }
  | { kind: "spinner"; angle: number }
  | { kind: "slider"; at: Vec; vel: Vec }
  | { kind: "sweeper"; angle: number; omega: number }
  | { kind: "door"; k: number; closed: boolean };

export const WINDMILL_R = 0.22;
export const SAIL_SHUTS = 0.36;
export const SLIDER_R = 0.06;
export const DOOR = { slide: 0.4, r: 0.3, closedFrom: 0.8 };
function doorShut(m: { period: number; shut: number; phase?: number }, t: number) {
  const u = t / m.period + (m.phase ?? 0);
  const f = u - Math.floor(u);
  const e = Math.min(0.2, DOOR.slide / m.period);
  if (f < e) return f / e;
  if (f < m.shut) return 1;
  if (f < m.shut + e) return 1 - (f - m.shut) / e;
  return 0;
}

export function poseOf(m: Mover, t: number): MoverPose {
  if (m.kind === "windmill") {
    const angle = m.omega * t;
    const step = (Math.PI * 2) / m.arms;
    let closed = false;
    for (let k = 0; k < m.arms; k++) {
      const a = ((((angle + k * step - Math.PI) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      if (Math.abs(a) < SAIL_SHUTS) closed = true;
    }
    return { kind: "windmill", angle, closed };
  }
  if (m.kind === "spinner") return { kind: "spinner", angle: m.omega * t };
  if (m.kind === "sweeper") {
    const ph = (t / m.period + (m.phase ?? 0)) * DTWO_PI;
    return {
      kind: "sweeper",
      angle: datan2(m.dir.y, m.dir.x) + m.arc * dsin(ph),
      omega: (m.arc * dcos(ph) * DTWO_PI) / m.period,
    };
  }
  if (m.kind === "door") {
    const k = doorShut(m, t);
    return { kind: "door", k, closed: k >= DOOR.closedFrom };
  }
  const w = (Math.PI * 2) / m.period;
  const ph = (t / m.period + (m.phase ?? 0)) * Math.PI * 2;
  const k = (1 - dcos(ph)) / 2;
  const dk = (dsin(ph) * w) / 2;
  return {
    kind: "slider",
    at: { x: m.a.x + (m.b.x - m.a.x) * k, y: m.a.y + (m.b.y - m.a.y) * k },
    vel: { x: (m.b.x - m.a.x) * dk, y: (m.b.y - m.a.y) * dk },
  };
}

export function sliderGap(p: Vec, m: Extract<Mover, { kind: "slider" }>) {
  const hx = m.size.x / 2,
    hy = m.size.y / 2;
  const from = { x: p.x - m.a.x, y: p.y - m.a.y },
    to = { x: p.x - m.b.x, y: p.y - m.b.y };
  if (crosses(from, to, hx, hy)) return 0;
  const toBox = (q: Vec) => hyp(Math.max(Math.abs(q.x) - hx, 0), Math.max(Math.abs(q.y) - hy, 0));
  const corners = [-1, 1].flatMap((sx) => [-1, 1].map((sy) => lineGap({ x: sx * hx, y: sy * hy }, from, to)));
  return Math.min(toBox(from), toBox(to), ...corners);
}
function crosses(a: Vec, b: Vec, hx: number, hy: number) {
  let lo = 0,
    hi = 1;
  for (const [p, d, h] of [
    [a.x, b.x - a.x, hx],
    [a.y, b.y - a.y, hy],
  ]) {
    if (d === 0) {
      if (Math.abs(p) > h) return false;
      continue;
    }
    const t0 = (-h - p) / d,
      t1 = (h - p) / d;
    lo = Math.max(lo, Math.min(t0, t1));
    hi = Math.min(hi, Math.max(t0, t1));
  }
  return lo <= hi;
}
const lineGap = (p: Vec, a: Vec, b: Vec) => {
  const q = closest(p, a, b);
  return hyp(p.x - q.x, p.y - q.y);
};

export function sliderRect(at: Vec, size: Vec): Vec[] {
  const hx = size.x / 2,
    hy = size.y / 2;
  return [v(at.x - hx, at.y - hy), v(at.x + hx, at.y - hy), v(at.x + hx, at.y + hy), v(at.x - hx, at.y + hy)];
}

export function newSim(course: Course, seed = 53): Sim {
  return {
    t: 0,
    x: course.tee.x,
    y: course.tee.y,
    vx: 0,
    vy: 0,
    z: 0,
    vz: 0,
    mode: "aim",
    modeT: 0,
    rollT: 0,
    strokes: 0,
    rest: { ...course.tee },
    cupScale: 1,
    armed: null,
    shot: null,
    bag: [],
    boxes: course.boxes.map(() => false),
    portalLock: -1,
    onRamp: false,
    ramp: -1,
    lipT: 0,
    r: BALL_R,
    cartT: 0,
    multi: false,
    shieldUntil: 0,
    frozenUntil: 0,
    stunUntil: 0,
    blindUntil: 0,
    coffeeUntil: 0,
    rattled: false,
    patches: [],
    knocked: false,
    knockFree: false,
    safe: { ...course.tee },
    tilt: v(0, 0),
    lucky: false,
    gone: course.bumpers.map(() => false),
    mines: (course.mines ?? []).map((m) => ({ ...m, live: true })),
    strikes: [],
    outGround: null,
    history: [],
    events: [],
    seed,
  };
}

const GHOST_TOP = 0.48;
export const maxSpeed = (sim: Sim) =>
  MAX_SPEED * (sim.armed === "rocket" ? 1.8 : sim.armed === "phase" && (sim.kit ?? 0) >= 2 ? GHOST_TOP : 1);

export function canShoot(sim: Sim) {
  if ((!sim.multi && sim.strokes >= MAX_STROKES) || sim.t < sim.frozenUntil || sim.t < sim.stunUntil) return false;
  return sim.mode === "aim" || (sim.mode === "roll" && sim.z <= 0 && sim.t < sim.coffeeUntil);
}

export function shoot(sim: Sim, angle: number, power: number) {
  if (!canShoot(sim)) return;
  sim.history.push({
    x: sim.x,
    y: sim.y,
    strokes: sim.strokes,
    bag: [...sim.bag],
    boxes: [...sim.boxes],
    cupScale: sim.cupScale,
    ...(sim.ride ? { ride: { ...sim.ride } } : {}),
  });
  if (sim.history.length > 3) sim.history.shift();
  let a = angle,
    k = Math.max(0, Math.min(1, power));
  if (sim.rattled) {
    sim.rattled = false;
    k = Math.min(1.45, k * 1.4 + 0.08);
    a += (rng(sim.seed + Math.round(sim.t * 240))() - 0.5) * 0.36;
  }
  const speed = maxSpeed(sim) * k * (sim.chill ? chillOf(sim.kit) : 1) * (sim.slimed ? SLIMED : 1);
  if (sim.chill) sim.chill = false;
  if (sim.slimed) sim.slimed = false;
  sim.vx = dcos(a) * speed;
  sim.vy = dsin(a) * speed;
  sim.shot = sim.armed;
  sim.armed = null;
  if (sim.shot === "spring") {
    sim.vz = 6 + power * 8;
    sim.z = 0.02;
  }
  if (sim.shot === "cart") sim.cartT = 1.6;
  if (sim.shot === "jumbo") sim.r = BALL_R * JUMBO;
  sim.strokes++;
  sim.knocked = false;
  if (!sim.ride) sim.rest = { x: sim.x, y: sim.y };
  else sim.off = sim.ride.i;
  setMode(sim, "roll");
  sim.events.push({ type: "hit", x: sim.x, y: sim.y, power });
}

export function activate(sim: Sim, i: number) {
  const p = sim.bag[i];
  if (!p) return;
  if (sim.mode !== "aim" || TARGETED.includes(p)) return;
  if (p === "missile" || p === "horn" || p === "flash" || p === "swap") return;
  if (p === "coffee" || p === "shield") {
    sim.bag.splice(i, 1);
    if (p === "coffee") sim.coffeeUntil = sim.t + COFFEE_S;
    else sim.shieldUntil = sim.t + SHIELD_S;
    sim.events.push({ type: p, x: sim.x, y: sim.y, power: 1 });
    return;
  }
  if (p === "mulligan") {
    const last = sim.history.pop();
    if (!last) return;
    sim.bag.splice(i, 1);
    Object.assign(sim, { x: last.x, y: last.y, strokes: last.strokes, cupScale: last.cupScale, rest: { x: last.x, y: last.y } });
    return;
  }
  sim.bag.splice(i, 1);
  if (p === "bigcup") sim.cupScale = 1.8;
  else {
    if (sim.armed) sim.bag.push(sim.armed);
    sim.armed = p;
  }
}

export const LASER_R = 3;
export const MINE_R = 2.2;
export const CHECK_R = 5;
export const CUP_SAFE_R = 3.2;
export const OUT_S = 1.1;

export const byTheCup = (c: Course, sim: Sim) =>
  !!sim.home && [c.cup, ...(c.cups ?? [])].some((k) => hyp(k.x - sim.x, k.y - sim.y) < CUP_SAFE_R);
export const onPad = (sim: Sim) =>
  sim.era === 2 && !!sim.home && (!!sim.spared || hyp(sim.home.x - sim.x, sim.home.y - sim.y) < PAD_SAFE_R);
export const untouchable = (c: Course, sim: Sim) => sim.t < sim.shieldUntil || byTheCup(c, sim) || onPad(sim);

export function explode(sim: Sim) {
  const home = sim.home!;
  sim.pops = (sim.pops ?? 0) + 1;
  sim.events.push({ type: "pop", x: sim.x, y: sim.y, power: 1 });
  sim.outGround = null;
  sim.r = BALL_R;
  sim.cartT = 0;
  sim.frozenUntil = 0;
  if (sim.slimed) sim.slimed = false;
  sim.vx = sim.vy = sim.vz = 0;
  sim.knocked = true;
  sim.rest = { ...home };
  setMode(sim, "out");
}

export function spare(sim: Sim) {
  if ((sim.kit ?? 0) < 2 || sim.spared) return;
  sim.spared = true;
  if (sim.strokes <= 1) return;
  sim.strokes--;
  sim.events.push({ type: "refund", x: sim.x, y: sim.y, power: 1 });
}

export function boom(c: Course, sim: Sim, x: number, y: number, speed: number) {
  if (untouchable(c, sim)) return false;
  if (sim.home) explode(sim);
  else blast(sim, x, y, speed);
  return true;
}

export function blast(sim: Sim, x: number, y: number, speed: number, c?: Course) {
  if (sim.t < sim.shieldUntil || (c && byTheCup(c, sim)) || onPad(sim)) return;
  sim.frozenUntil = 0;
  const dx = sim.x - x,
    dy = sim.y - y,
    d = hyp(dx, dy) || 1;
  const a = d < 0.05 ? sim.seed : datan2(dy, dx);
  sim.vx = (d < 0.05 ? dcos(a) : dx / d) * speed;
  sim.vy = (d < 0.05 ? dsin(a) : dy / d) * speed;
  sim.vz = 8;
  sim.z = 0.02;
  if (sim.mode === "aim") knock(sim);
  else if (!sim.knocked) {
    sim.knocked = true;
    sim.safe = { ...sim.rest };
  }
}

export function knock(sim: Sim) {
  sim.knocked = true;
  if (!sim.ride) sim.rest = { x: sim.x, y: sim.y };
  sim.safe = { ...sim.rest };
  setMode(sim, "roll");
}

export function calm(world: World, p: Vec) {
  const wild = world.course.wild;
  if (!wild) return true;
  if (groundAt(world, p) === "poison") return false;
  if (wild.tides.some((td) => inPoly(p, td.poly))) return false;
  if (wild.cannons.some((k) => hyp(p.x - k.at.x, p.y - k.at.y) < k.r + BALL_R)) return false;
  if (wild.planets.some((k) => hyp(p.x - k.at.x, p.y - k.at.y) < k.r)) return false;
  return wild.traffic.every((tr) => lineGap(p, ...lane(tr)) > tr.r + BALL_R * 2);
}

const SAFE_STEP = 0.5;
const SAFE_PAD = BALL_R * 1.6;
const AROUND = [v(0, 0), v(SAFE_PAD, 0), v(-SAFE_PAD, 0), v(0, SAFE_PAD), v(0, -SAFE_PAD)];
export function standable(world: World, p: Vec) {
  const c = world.course;
  for (const o of AROUND) if (HAZARDS.includes(groundAt(world, { x: p.x + o.x, y: p.y + o.y }))) return false;
  for (const s of nearSegs(world, p.x, p.y)) {
    const q = closest(p, s.a, s.b);
    if (hyp(p.x - q.x, p.y - q.y) < s.r + SAFE_PAD) return false;
  }
  for (const bl of c.blocks) if (!bl.roof && inPoly(p, bl.poly)) return false;
  for (const b of c.bumpers) if (hyp(p.x - b.at.x, p.y - b.at.y) < b.r + SAFE_PAD) return false;
  for (const pr of c.props) if (pr.solid && hyp(p.x - pr.at.x, p.y - pr.at.y) < pr.r + SAFE_PAD) return false;
  for (const k of [c.cup, ...(c.cups ?? [])]) if (hyp(p.x - k.x, p.y - k.y) < CUP_R * 2) return false;
  return !c.wild || calm(world, p);
}

export function fireTargeted(sim: Sim, course: Course, i: number, at: Vec) {
  const p = sim.bag[i];
  if (!p || !TARGETED.includes(p) || sim.mode !== "aim") return;
  sim.bag.splice(i, 1);
  if (p === "laser") sim.strikes.push({ x: at.x, y: at.y, t: sim.t + 0.9 });
  else if (p === "mine") sim.mines.push({ x: at.x, y: at.y, live: true, ...(sim.home ? { laid: true } : {}) });
  else if (p === "honey") {
    sim.patches.push({ kind: "honey", x: at.x, y: at.y, r: 2.4, until: sim.t + HONEY_S });
    sim.events.push({ type: "honey", x: at.x, y: at.y, power: 1 });
  } else if (p === "freeze") {
    sim.patches.push({ kind: "ice", x: at.x, y: at.y, r: 4.2, until: sim.t + ICE_S });
    sim.events.push({ type: "freeze", x: at.x, y: at.y, power: 1 });
  } else if (!WORLD_ONLY_TARGETED.includes(p)) {
    const dx = at.x - sim.x,
      dy = at.y - sim.y,
      d = hyp(dx, dy) || 1;
    const end = { x: sim.x + (dx / d) * 80, y: sim.y + (dy / d) * 80 };
    course.bumpers.forEach((b, k) => {
      const q = closest(b.at, sim, end);
      if (hyp(q.x - b.at.x, q.y - b.at.y) < b.r + 0.4) sim.gone[k] = true;
    });
    for (const m of sim.mines) {
      const q = closest(m, sim, end);
      if (hyp(q.x - m.x, q.y - m.y) < 0.8) m.live = false;
    }
    sim.events.push({ type: "rail", x: sim.x, y: sim.y, x2: end.x, y2: end.y, power: 1 });
  }
}

export function hop(sim: Sim) {
  if (sim.mode !== "roll" || sim.shot !== "jump" || sim.z > 0) return;
  sim.vz = 11;
  sim.z = 0.02;
  sim.shot = null;
  sim.events.push({ type: "launch", x: sim.x, y: sim.y, power: 0.6 });
}

export function brake(sim: Sim) {
  if (sim.mode !== "roll" || sim.shot !== "brake" || sim.z > 0) return;
  sim.vx = sim.vy = 0;
  sim.shot = null;
  sim.events.push({ type: "stop", x: sim.x, y: sim.y, power: 1 });
}

export function setMode(sim: Sim, mode: Sim["mode"]) {
  sim.mode = mode;
  sim.modeT = 0;
  if (sim.ride) delete sim.ride;
  if (sim.adrift) delete sim.adrift;
  if (sim.warps) delete sim.warps;
  if (mode !== "roll") {
    delete sim.flown;
    delete sim.off;
    if (sim.gust) delete sim.gust;
  }
  if (mode === "roll") sim.rollT = 0;
}

const GRAZE = 1;
const RIVAL = 1.6;
const MOST_WARPS = 8;
const OUT_OF_PORTAL = 3.6;

function bar(sim: Sim, at: Vec, angle: number, L: number, w: number, omega: number) {
  const tip = { x: at.x + dcos(angle) * L, y: at.y + dsin(angle) * L };
  const q = closest(sim, at, tip);
  const vs = { x: -omega * (q.y - at.y), y: omega * (q.x - at.x) };
  return collide(sim, at, tip, w / 2, 0.75, vs, true);
}

export const RESTING = 0.005;
const MISS = 0.001;
const touches = (d: number, r: number, ballR: number) => d < r + ballR - RESTING;
function perTick(m: Mover) {
  if (m.kind === "spinner") return Math.abs(m.omega) * m.L * DT;
  if (m.kind === "sweeper") return ((m.arc * DTWO_PI) / m.period) * m.L * DT;
  if (m.kind === "slider") return ((hyp(m.b.x - m.a.x, m.b.y - m.a.y) * Math.PI) / m.period) * DT;
  return 0;
}
export const reachSlack = (m: Mover) => RESTING + MISS + perTick(m) / 2;
export function reaches(m: Mover, p: Vec, ballR: number) {
  const slack = MISS + perTick(m) / 2;
  const sure = (d: number, r: number) => touches(d + slack, r, ballR);
  if (m.kind === "spinner") return sure(hyp(p.x - m.at.x, p.y - m.at.y), m.L + m.w / 2);
  if (m.kind === "windmill") return sure(lineGap(p, m.mouth[0], m.mouth[1]), WINDMILL_R);
  if (m.kind === "door") return sure(lineGap(p, m.a, m.b), DOOR.r);
  if (m.kind === "slider") return sure(sliderGap(p, m), SLIDER_R);
  const ux = p.x - m.at.x,
    uy = p.y - m.at.y,
    d = hyp(ux, uy);
  if (!sure(d, m.L + m.w / 2)) return false;
  if (sure(d, m.w / 2) || ux * m.dir.x + uy * m.dir.y >= d * dcos(m.arc)) return true;
  return [m.arc, -m.arc].some((a) => {
    const tip = { x: m.at.x + (m.dir.x * dcos(a) - m.dir.y * dsin(a)) * m.L, y: m.at.y + (m.dir.x * dsin(a) + m.dir.y * dcos(a)) * m.L };
    return sure(lineGap(p, m.at, tip), m.w / 2);
  });
}
const inLane = (tr: Traffic, p: Vec, ballR: number) => touches(lineGap(p, ...lane(tr)) + MISS + (topSpeed(tr) * DT) / 2, tr.r, ballR);
type Sheep = Extract<Platform, { kind: "sheep" }>;
const inPasture = (p: Sheep, sim: Sim) =>
  touches(lineGap(sim, p.a, p.b) + MISS + ((hyp(p.b.x - p.a.x, p.b.y - p.a.y) * Math.PI) / (0.5 - p.wait) / p.period / 4) * DT, p.r, sim.r);
export const restless = (c: Course, sim: Sim) =>
  !!c.wild &&
  !sim.ride &&
  (c.wild.tides.some((td) => inPoly(sim, td.poly)) ||
    c.wild.traffic.some((tr, i) => !sim.live?.wrecked[i] && inLane(tr, sim, sim.r)) ||
    (!!sim.live && c.wild.platforms.some((p) => p.kind === "sheep" && inPasture(p, sim))));
export function carry(c: Course, sim: Sim) {
  if (!c.wild || !sim.ride) return;
  const at = carried(c.wild, sim.ride, sim.t);
  sim.x = at.x;
  sim.y = at.y;
}
const inRun = (p: Vec, m: Mover) =>
  m.kind === "slider" && crosses(v(p.x - m.a.x, p.y - m.a.y), v(p.x - m.b.x, p.y - m.b.y), m.size.x / 2, m.size.y / 2);
const backHome = (sim: Sim) => {
  if (sim.home) return explode(sim);
  sim.vx = sim.vy = sim.vz = sim.z = 0;
  if (sim.mode !== "roll") sim.rest = { ...sim.safe };
  setMode(sim, "out");
};

function crate(sim: Sim, world: World, at: Vec, size: Vec, vel: Vec): number | null {
  const hx = size.x / 2,
    hy = size.y / 2,
    dx = sim.x - at.x,
    dy = sim.y - at.y;
  if (Math.abs(dx) < hx && Math.abs(dy) < hy) {
    const out = SLIDER_R + sim.r;
    const [x0, x1, y0, y1] = [at.x - hx, at.x + hx, at.y - hy, at.y + hy];
    const exits = [
      { cost: hx + dx, p: v(x0 - out, sim.y), n: v(-1, 0), side: [v(x0, y0), v(x0, y1)] },
      { cost: hx - dx, p: v(x1 + out, sim.y), n: v(1, 0), side: [v(x1, y0), v(x1, y1)] },
      { cost: hy + dy, p: v(sim.x, y0 - out), n: v(0, -1), side: [v(x0, y0), v(x1, y0)] },
      { cost: hy - dy, p: v(sim.x, y1 + out), n: v(0, 1), side: [v(x0, y1), v(x1, y1)] },
    ].sort((a, b) => a.cost - b.cost);
    const exit = exits.find((e) => landable(world, e.p));
    if (!exit) {
      backHome(sim);
      return null;
    }
    sim.x = exit.p.x - exit.n.x * RESTING * 2;
    sim.y = exit.p.y - exit.n.y * RESTING * 2;
    const shoved = collide(sim, exit.side[0], exit.side[1], SLIDER_R, 0.6, vel, true);
    sim.x = exit.p.x;
    sim.y = exit.p.y;
    return shoved;
  }
  let shoved = 0;
  for (const [a, b] of edges(sliderRect(at, size))) shoved += collide(sim, a, b, SLIDER_R, 0.6, vel, true);
  return shoved;
}

function collide(sim: Sim, a: Vec, b: Vec, r: number, bounce: number, vs?: Vec, mover = false): number {
  const q = closest(sim, a, b);
  let dx = sim.x - q.x,
    dy = sim.y - q.y;
  const d = hyp(dx, dy);
  const R = r + sim.r;
  if (mover && sim.mode === "aim" ? !touches(d, r, sim.r) : d >= R) return 0;
  if (d < 1e-6) {
    dx = -(b.y - a.y);
    dy = b.x - a.x;
  }
  const n = 1 / hyp(dx, dy);
  const nx = dx * n,
    ny = dy * n;
  sim.x = q.x + nx * R;
  sim.y = q.y + ny * R;
  const sx = vs?.x ?? 0,
    sy = vs?.y ?? 0;
  const rx = sim.vx - sx,
    ry = sim.vy - sy;
  const vn = rx * nx + ry * ny;
  if (vn >= 0) return 0;
  const tx = rx - vn * nx,
    ty = ry - vn * ny;
  const keep = -vn > GRAZE ? 0.94 : 1;
  sim.vx = sx + tx * keep - vn * bounce * nx;
  sim.vy = sy + ty * keep - vn * bounce * ny;
  return -vn;
}

const CONTACT = 0.02;

function unheld(world: World, sim: Sim, ax: number, ay: number, ghost: boolean, through = false) {
  const normals: Vec[] = [];
  for (const s of nearSegs(world, sim.x, sim.y)) {
    if (s.h <= sim.z || through || (ghost && !s.rim)) continue;
    const q = closest(sim, s.a, s.b);
    const d = hyp(sim.x - q.x, sim.y - q.y);
    if (d > 1e-6 && d < s.r + sim.r + CONTACT) normals.push({ x: (sim.x - q.x) / d, y: (sim.y - q.y) / d });
  }
  for (const pr of world.course.props) {
    if (!pr.solid || pr.h <= sim.z || ghost) continue;
    const d = hyp(sim.x - pr.at.x, sim.y - pr.at.y);
    if (d > 1e-6 && d < pr.r + sim.r + CONTACT) normals.push({ x: (sim.x - pr.at.x) / d, y: (sim.y - pr.at.y) / d });
  }
  const free = (x: number, y: number) => normals.every((n) => x * n.x + y * n.y >= -1e-9);
  if (free(ax, ay)) return hyp(ax, ay);
  let slide = 0;
  for (const n of normals) {
    const into = ax * n.x + ay * n.y;
    if (into >= 0) continue;
    const px = ax - into * n.x,
      py = ay - into * n.y;
    if (free(px, py)) slide = Math.max(slide, hyp(px, py));
  }
  return slide;
}

function hazard(sim: Sim, g: Ground) {
  sim.outGround = g;
  sim.r = BALL_R;
  sim.cartT = 0;
  if (!(sim.knockFree && sim.knocked) && !sim.scout) sim.strokes++;
  else if (sim.knocked && sim.home) spare(sim);
  if (sim.slimed) sim.slimed = false;
  if (sim.home) sim.rest = { ...sim.home };
  else if (sim.knocked) sim.rest = { ...sim.safe };
  sim.vx = sim.vy = sim.vz = 0;
  setMode(sim, "out");
  sim.events.push({ type: "splash", x: sim.x, y: sim.y, power: 1 });
}

function reachCheckpoint(sim: Sim, cps: Vec[]) {
  for (let i = cps.length - 1; i > (sim.cp ?? -1); i--) {
    const k = cps[i];
    if (hyp(sim.x - k.x, sim.y - k.y) >= CHECK_R) continue;
    sim.cp = i;
    sim.home = { x: k.x, y: k.y };
    if (sim.spared) sim.spared = false;
    sim.events.push({ type: "checkpoint", x: k.x, y: k.y, power: i });
    return;
  }
}

const ROAD_HEIGHT = 1.3;
const VEHICLES: Traffic["skin"][] = ["car", "bus"];
const SPLAT = 3;
const HITCH = 7;
function meetSheep(sim: Sim, w: Wild) {
  for (let i = 0; i < w.platforms.length; i++) {
    const p = w.platforms[i];
    if (p.kind !== "sheep" || sim.z > 0.9) continue;
    const { at, vel } = deckOf(p, sim.t);
    const dx = sim.x - at.x,
      dy = sim.y - at.y,
      d = hyp(dx, dy);
    if (sim.off === i) {
      if (d > p.r + sim.r + 0.1) delete sim.off;
      continue;
    }
    if (!touches(d, p.r, sim.r)) continue;
    if (sim.mode === "roll" && (hyp(sim.vx - vel.x, sim.vy - vel.y) > HITCH || sim.shot === "jumbo")) {
      collide(sim, at, at, p.r, 0.6, vel, true);
      sim.events.push({ type: "bump", x: at.x, y: at.y, power: 0.5 });
      continue;
    }
    if (sim.mode === "roll") sim.rest = { x: sim.x, y: sim.y };
    sim.shot = null;
    sim.r = BALL_R;
    sim.vx = sim.vy = sim.vz = sim.z = 0;
    setMode(sim, "aim");
    const n = d > 0.01 ? 0.4 / d : 0;
    sim.ride = { i, x: dx * n, y: dy * n };
    sim.x = at.x + dx * n;
    sim.y = at.y + dy * n;
    sim.events.push({ type: "hitch", x: at.x, y: at.y, power: 1 });
    return true;
  }
  return false;
}
const GROWS = { over: 4, burst: 2.5 };
const snowball = (sim: Sim) => !!sim.kit && sim.shot !== "jumbo" && sim.r > BALL_R * 1.02;
const bowls = (sim: Sim) => sim.shot === "jumbo" || (!!sim.kit && (sim.shot === "rocket" || sim.r > BALL_R * 1.4));
function burst(sim: Sim) {
  sim.r = BALL_R;
  sim.events.push({ type: "burst", x: sim.x, y: sim.y, power: 1 });
}
const LIFT_OFF = 1.5;
export const SOFT_PROPS: PropKind[] = ["tree", "pine", "palm", "cactus", "bush", "snowman", "fern", "cherry", "maple", "lamp", "lantern"];
const LANDING = 1;
const pull = v(0, 0);
export function grade(c: Course, p: Vec) {
  pull.x = 0;
  pull.y = 0;
  for (const z of c.zones) {
    if (z.kind === "slope") {
      if (!inPoly(p, z.poly)) continue;
      pull.x += z.dir.x * z.strength;
      pull.y += z.dir.y * z.strength;
    } else if (z.kind === "mound") {
      const q = z.to ? closest(p, z.center, z.to) : z.center;
      const dx = p.x - q.x,
        dy = p.y - q.y;
      const d = hyp(dx, dy);
      if (d < z.radius && d > 0.05) {
        const f = z.strength * dsin((d / z.radius) * Math.PI);
        pull.x += (dx / d) * f;
        pull.y += (dy / d) * f;
      }
    }
  }
  return pull;
}
const climbing = (hx: number, hy: number, sim: Sim) => -(hx * sim.vx + hy * sim.vy) / GRAVITY;
const KINK = 1;
const BESIDE = 0.5;
function crests(c: Course, p: Vec, was: Vec, hx: number, hy: number) {
  const jx = was.x - hx,
    jy = was.y - hy;
  const jump = hyp(jx, jy);
  if (jump < KINK) return true;
  for (const s of [BESIDE, -BESIDE]) {
    const g = grade(c, { x: p.x - (jy / jump) * s, y: p.y + (jx / jump) * s });
    if (hyp(g.x - hx, g.y - hy) > jump / 2) return false;
  }
  return true;
}

export function step(sim: Sim, world: World, dt = DT) {
  landStrikes(world.course, sim.t + dt, [sim], sim.strikes, sim.gone, sim.mines, sim.events);
  stepBall(sim, world, dt);
}

export function landStrikes(
  c: Course,
  t: number,
  balls: Sim[],
  strikes: Sim["strikes"],
  gone: boolean[],
  mines: Sim["mines"],
  events: Ev[],
) {
  for (let k = 0; k < strikes.length; k++) {
    const st = strikes[k];
    if (t < st.t) continue;
    c.bumpers.forEach((b, i) => {
      if (hyp(b.at.x - st.x, b.at.y - st.y) < LASER_R + b.r) gone[i] = true;
    });
    for (const m of mines) if (hyp(m.x - st.x, m.y - st.y) < LASER_R) m.live = false;
    for (const b of balls) {
      if (b.mode !== "aim" && b.mode !== "roll") continue;
      const d = hyp(b.x - st.x, b.y - st.y);
      if (d < LASER_R) boom(c, b, st.x, st.y, 24);
      else if (d < LASER_R + 1) blast(b, st.x, st.y, 24, c);
    }
    events.push({ type: "boom", x: st.x, y: st.y, power: 1 });
    strikes.splice(k--, 1);
  }
}

export function stepBall(sim: Sim, world: World, dt = DT) {
  const c = world.course;
  sim.t += dt;
  sim.modeT += dt;
  sim.lipT = Math.max(0, sim.lipT - dt);

  if (sim.mode === "sunk") return;
  if (sim.mode === "out") {
    if (sim.modeT > OUT_S) {
      sim.x = sim.rest.x;
      sim.y = sim.rest.y;
      sim.z = 0;
      sim.shot = null;
      setMode(sim, "aim");
    }
    return;
  }
  if (sim.t < sim.frozenUntil) {
    sim.vx = sim.vy = sim.vz = sim.z = 0;
    if (sim.mode === "roll") {
      sim.rest = { x: sim.x, y: sim.y };
      sim.shot = null;
      setMode(sim, "aim");
    }
    return;
  }

  if (c.wild && sim.mode === "aim") {
    if (sim.ride) {
      carry(c, sim);
      return;
    }
    const wet = c.wild.tides.find((td) => drowns(td, sim.t) && inPoly(sim, td.poly));
    if (sim.kit) {
      if (wet || surging(sim.live, sim.t)) {
        if (HAZARDS.includes(groundUnder(world, sim))) return explode(sim);
      }
    } else if (wet) return hazard(sim, wet.ground);
  }

  const through = sim.shot === "phase";
  const ghost = sim.shot === "ghost" || through;
  let shoved = 0;
  for (const [i, m] of (through ? [] : c.movers).entries()) {
    if (sim.live?.broken[i]) continue;
    if (sim.mode === "aim" && !reaches(m, sim, sim.r)) continue;
    const pose = poseOf(m, sim.t);
    if (pose.kind === "windmill" && m.kind === "windmill") {
      if (pose.closed && sim.z < 1) shoved += collide(sim, m.mouth[0], m.mouth[1], WINDMILL_R, 0.6, undefined, true);
    } else if (pose.kind === "spinner" && m.kind === "spinner") {
      if (sim.z > 1) continue;
      for (let k = 0; k < m.arms; k++) shoved += bar(sim, m.at, pose.angle + (k * Math.PI * 2) / m.arms, m.L, m.w, m.omega);
    } else if (pose.kind === "slider" && m.kind === "slider") {
      if (sim.z > 1.2) continue;
      const push = crate(sim, world, pose.at, m.size, pose.vel);
      if (push === null) return;
      shoved += push;
    } else if (pose.kind === "sweeper" && m.kind === "sweeper") {
      if (sim.z > 1) continue;
      shoved += bar(sim, m.at, pose.angle, m.L, m.w, pose.omega);
    } else if (pose.kind === "door" && m.kind === "door") {
      if (pose.closed && sim.z < 1) shoved += collide(sim, m.a, m.b, DOOR.r, 0.6, undefined, true);
    }
  }
  if (c.wild && !through)
    for (const [i, tr] of c.wild.traffic.entries()) {
      if (sim.z > ROAD_HEIGHT || (sim.mode === "aim" && !inLane(tr, sim, sim.r)) || sim.live?.wrecked[i]) continue;
      if (sim.kit && sim.shot === "jumbo") continue;
      const pace = roadPace(sim.live, sim.t);
      for (let j = 0; j < tr.n; j++) {
        const u = roadUser(tr, j, roadClock(sim.live, sim.t));
        const vel = { x: u.vel.x * pace, y: u.vel.y * pace };
        const hit = collide(sim, u.tail, u.nose, tr.r, tr.bounce, vel, true);
        shoved += hit;
        if (sim.kit && hit > 1) {
          if (VEHICLES.includes(tr.skin) && hit > SPLAT && !untouchable(c, sim)) return explode(sim);
          if (sim.mode === "roll") sim.knocked = true;
        }
        if (hit > 1) sim.events.push({ type: "bump", x: sim.x, y: sim.y, power: Math.min(1, hit / MAX_SPEED) });
      }
    }
  if (sim.kit && !through && c.wild && meetSheep(sim, c.wild)) return;
  if (sim.mode === "aim") {
    if (shoved > 0.2) {
      setMode(sim, "roll");
      if (sim.kit) sim.knocked = true;
    } else {
      sim.vx = sim.vy = 0;
      return;
    }
  }

  sim.rollT += dt;
  const p = { x: sim.x, y: sim.y };
  const grounded = sim.z <= 0;
  let ax = 0,
    ay = 0;
  let svx = 0,
    svy = 0;

  for (const w of grounded ? [] : c.wells) {
    const dx = w.at.x - p.x,
      dy = w.at.y - p.y;
    const d = hyp(dx, dy);
    if (d < w.r && d > 0.01) {
      const f = w.strength * dpow(1 - d / w.r, 0.6);
      ax += (dx / d) * f;
      ay += (dy / d) * f;
    }
  }

  for (const z of c.zones) {
    if (z.kind !== "wind" || !inPoly(p, z.poly)) continue;
    const gust = z.strength * gustShape(z.dir, sim.t);
    const k = grounded ? 0.35 : 1;
    ax += z.dir.x * gust * k;
    ay += z.dir.y * gust * k;
  }

  for (const k of (sim.kit && through ? null : c.wild?.planets) ?? []) {
    const dx = k.at.x - p.x,
      dy = k.at.y - p.y;
    const d = hyp(dx, dy);
    if (d >= k.r || d < 0.01) continue;
    const f = k.pull * (1 - d / k.r);
    ax += (dx / d) * f;
    ay += (dy / d) * f;
  }

  const hill = grade(c, p);
  const hx = hill.x,
    hy = hill.y;
  const tilt = (sim.tilt ??= v(hx, hy));
  const wind = sim.flown ? null : (windOf(sim) ?? c.wind);
  if (wind) {
    const gust = gustOf(wind, sim.t) * (grounded ? (sim.gust ? PLACED_WIND_ON_GROUND : WIND_ON_GROUND) : 1);
    ax += wind.dir.x * gust;
    ay += wind.dir.y * gust;
  }

  if (grounded) {
    const under = groundUnder(world, sim, p);
    const g = through && HAZARDS.includes(under) ? (c.surface ?? "green") : under;
    const climb = climbing(hx, hy, sim);
    const free = climbing(tilt.x, tilt.y, sim) - GRAVITY * dt;
    const lifts = sim.rollT > dt && free > climb && crests(c, p, tilt, hx, hy);
    if (HAZARDS.includes(g) && !lifts) {
      if (!sim.kit || !c.wild?.float || g !== "void") return hazard(sim, g);
      if (!sim.adrift) sim.events.push({ type: "float", x: p.x, y: p.y, power: 1 });
      sim.adrift = (sim.adrift ?? 0) + dt;
      if (sim.adrift > c.wild.float) return hazard(sim, g);
    } else if (sim.adrift) delete sim.adrift;
    const loaded = through ? undefined : c.wild?.cannons.find((k) => hyp(p.x - k.at.x, p.y - k.at.y) < k.r);
    if (loaded) return fireCannon(sim, loaded);
    const deck = c.wild?.platforms.length && HAZARDS.includes(groundAt(world, p)) ? deckUnder(c.wild, p, sim.t) : null;
    if (deck) {
      svx += deck.vel.x;
      svy += deck.vel.y;
    }
    if (!through) launchPads(sim);
    let inRamp = false;
    ax += hx;
    ay += hy;
    for (let zi = 0; zi < c.zones.length; zi++) {
      const z = c.zones[zi];
      if (z.kind === "boost") {
        if (!inPoly(p, z.poly)) continue;
        ax += z.dir.x * z.strength;
        ay += z.dir.y * z.strength;
      } else if (z.kind === "conveyor") {
        if (!inPoly(p, z.poly)) continue;
        svx += z.dir.x * z.speed;
        svy += z.dir.y * z.speed;
      } else if (z.kind === "ramp") {
        if (!inPoly(p, z.poly)) continue;
        inRamp = true;
        sim.ramp = zi;
        const along = sim.vx * z.dir.x + sim.vy * z.dir.y;
        if (along > 0) {
          ax -= z.dir.x * 3;
          ay -= z.dir.y * 3;
        }
      }
    }
    const rz = sim.ramp >= 0 ? c.zones[sim.ramp] : null;
    if (sim.onRamp && !inRamp && rz?.kind === "ramp") {
      const along = sim.vx * rz.dir.x + sim.vy * rz.dir.y;
      if (along > 3) {
        sim.vz = Math.min(13, along * rz.lift);
        sim.z = 0.02;
        sim.events.push({ type: "launch", x: p.x, y: p.y, power: along / MAX_SPEED });
      }
      sim.ramp = -1;
    }
    sim.onRamp = inRamp;
    sim.vx += ax * dt;
    sim.vy += ay * dt;
    const decel = sim.cartT > 0 ? 0 : DECEL[g];
    sim.cartT = Math.max(0, sim.cartT - dt);
    const rx = sim.vx - svx,
      ry = sim.vy - svy;
    const rs = hyp(rx, ry);
    if (rs > 0) {
      const drop = Math.min(rs, (decel + rs * 0.12) * dt);
      sim.vx -= (rx / rs) * drop;
      sim.vy -= (ry / rs) * drop;
    }
    if (sim.kit && c.wild) {
      if (g === "poison" && !sim.slimed) {
        sim.slimed = true;
        sim.events.push({ type: "slime", x: p.x, y: p.y, power: 1 });
      }
      if (g === "powder" && !byTheCup(c, sim)) sim.r = Math.min(BALL_R * JUMBO, sim.r + (rs * dt * BALL_R * (JUMBO - 1)) / GROWS.over);
    }
    const slow = !sim.adrift && rs < 0.12 && (deck ? true : svx === 0 && svy === 0) && sim.rollT > 0.05;
    const push = hyp(ax, ay);
    if (slow && (push < decel * 0.85 || unheld(world, sim, ax, ay, ghost, through) < decel * 0.85)) {
      sim.vx = sim.vy = 0;
      if (through && !((landable(world, sim) || (!!sim.kit && !!deck)) && clearOfBumpers(sim, c) && !c.movers.some((m) => inRun(sim, m))))
        return unghost(sim);
      if (g === "poison") return hazard(sim, g);
      if (snowball(sim)) burst(sim);
      if (!deck) sim.rest = { x: sim.x, y: sim.y };
      sim.shot = null;
      sim.r = BALL_R;
      setMode(sim, "aim");
      if (deck) sim.ride = { i: deck.i, x: deck.x, y: deck.y };
      return;
    }
    if (lifts && sim.z <= 0) {
      sim.vz = free;
      sim.z = (free - climb) * dt;
      if (free - climb > LIFT_OFF) sim.events.push({ type: "launch", x: p.x, y: p.y, power: Math.min(1, (free - climb) / 13) });
    }
    tilt.x = hx;
    tilt.y = hy;
  } else {
    sim.vx += ax * dt;
    sim.vy += ay * dt;
    sim.vz -= GRAVITY * dt;
    sim.vx *= 1 - 0.05 * dt;
    sim.vy *= 1 - 0.05 * dt;
    const climb = climbing(hx, hy, sim);
    sim.z += (sim.vz - climb) * dt;
    if (sim.z <= 0) {
      const hard = climb - sim.vz;
      const plug = c.wild ? plugOf(groundAt(world, p)) : undefined;
      const plugs = plug !== undefined;
      if (plugs) {
        sim.vx *= plug;
        sim.vy *= plug;
      }
      const up = hard > 5 && !plugs ? hard * 0.3 : 0;
      sim.z = up > 0 ? 0.001 : 0;
      sim.vz = up > 0 ? climb + up : 0;
      tilt.x = hx;
      tilt.y = hy;
      if (hard > LANDING) sim.events.push({ type: "land", x: sim.x, y: sim.y, power: Math.min(1, hard / 15) });
    }
  }

  sim.x += sim.vx * dt;
  sim.y += sim.vy * dt;
  if (through && (sim.x < 0 || sim.y < 0 || sim.x > c.w || sim.y > c.h)) return unghost(sim);

  let hit = 0;
  for (const s of nearSegs(world, sim.x, sim.y)) {
    if (s.h <= sim.z || through) continue;
    if (ghost && !s.rim) continue;
    hit = Math.max(hit, collide(sim, s.a, s.b, s.r, sim.shot === "bouncy" && !s.rim ? 1.35 : sim.shot === "bouncy" ? 1.15 : s.bounce));
  }
  if (hit > GROWS.burst && snowball(sim)) burst(sim);
  if (hit > 1) sim.events.push({ type: "bounce", x: sim.x, y: sim.y, power: Math.min(1, hit / MAX_SPEED) });
  if (!through && sim.z <= 0.8) bumpPlaced(sim);
  c.bumpers.forEach((b, i) => {
    if (sim.z > 0.8 || sim.gone[i] || sim.shot === "smoke" || through) return;
    const dx = sim.x - b.at.x,
      dy = sim.y - b.at.y;
    const d = hyp(dx, dy);
    const R = b.r + sim.r;
    const owner = c.wild?.table && sim.live ? sim.live.own[i] : null;
    if (owner && owner === sim.id) return;
    if (d < R && d > 0 && sim.shot === "jumbo") {
      sim.gone[i] = true;
      sim.vx *= 0.85;
      sim.vy *= 0.85;
      sim.events.push({ type: "smash", x: b.at.x, y: b.at.y, power: 1 });
    } else if (d < R && d > 0) {
      const nx = dx / d,
        ny = dy / d;
      sim.x = b.at.x + nx * R;
      sim.y = b.at.y + ny * R;
      const vn = sim.vx * nx + sim.vy * ny;
      if (vn < 0) {
        sim.vx -= 2 * vn * nx;
        sim.vy -= 2 * vn * ny;
      }
      const kick = b.kick * (sim.shot === "bouncy" ? 6 : 1) * (owner ? RIVAL : 1);
      if (c.wild?.table && sim.live) sim.live.own[i] = sim.id ?? null;
      sim.vx += nx * kick;
      sim.vy += ny * kick;
      sim.events.push({ type: "bump", x: b.at.x, y: b.at.y, power: 1 });
    }
  });

  for (const m of sim.mines) {
    if (!m.live || sim.z > TOUCHING || sim.shot === "smoke" || through || hyp(sim.x - m.x, sim.y - m.y) > sim.r + 0.55) continue;
    m.live = false;
    sim.events.push({ type: "mine", x: m.x, y: m.y, power: 1 });
    if (sim.live) {
      sim.live.due.push({ x: m.x, y: m.y, r: MINE_R, by: m.by });
      if (!m.laid) blast(sim, m.x, m.y, 20);
      continue;
    }
    if (!m.laid) blast(sim, m.x, m.y, 20);
    else if (boom(c, sim, m.x, m.y, 20) && sim.home) return;
  }

  const kegs = c.wild?.kegs;
  if (kegs && sim.live && !ghost && sim.z < 1)
    for (let i = 0; i < kegs.length; i++) {
      if (sim.live.kegs[i] === KEG.gone) continue;
      const struck = collide(sim, kegs[i], kegs[i], KEG.r, 0.7);
      if (struck <= KEG.hit || sim.live.kegs[i] >= 0) continue;
      sim.live.kegs[i] = sim.t + KEG.fuse;
      sim.events.push({ type: "fuse", x: kegs[i].x, y: kegs[i].y, power: 1 });
    }

  for (const [i, pr] of c.props.entries()) {
    if (!pr.solid || pr.h <= sim.z || ghost || sim.live?.felled[i]) continue;
    const dx = sim.x - pr.at.x,
      dy = sim.y - pr.at.y;
    const d = hyp(dx, dy);
    const R = pr.r + sim.r;
    if (d < R && d > 0 && sim.live && bowls(sim) && SOFT_PROPS.includes(pr.kind)) {
      sim.live.felled[i] = true;
      sim.vx *= 0.85;
      sim.vy *= 0.85;
      sim.events.push({ type: "smash", x: pr.at.x, y: pr.at.y, power: 1 });
    } else if (d < R && d > 0) {
      const nx = dx / d,
        ny = dy / d;
      sim.x = pr.at.x + nx * R;
      sim.y = pr.at.y + ny * R;
      const vn = sim.vx * nx + sim.vy * ny;
      if (vn < 0) {
        sim.vx -= 1.6 * vn * nx;
        sim.vy -= 1.6 * vn * ny;
        if (-vn > 1) sim.events.push({ type: "bounce", x: sim.x, y: sim.y, power: Math.min(1, -vn / MAX_SPEED) });
      }
    }
  }

  const sp = hyp(sim.vx, sim.vy),
    cap = MAX_SPEED * 2;
  if (sp > cap) {
    sim.vx *= cap / sp;
    sim.vy *= cap / sp;
  }

  if (sim.knocked && hyp(sim.x - sim.safe.x, sim.y - sim.safe.y) >= SAFE_STEP && standable(world, sim)) sim.safe = { x: sim.x, y: sim.y };
  if (sim.home && c.checkpoints) reachCheckpoint(sim, c.checkpoints);

  c.boxes.forEach((b, i) => {
    if (sim.boxes[i] || sim.z > TOUCHING || len(sim.x - b.x, sim.y - b.y) > 1.1) return;
    if (sim.bag.length >= BAG_SIZE) return;
    sim.boxes[i] = true;
    const draw = rng(sim.seed * 977 + i * 131 + sim.strokes * 7 + Math.round(sim.t * 240));
    if (sim.era === 2) {
      const stocked = sim.kit ? c.wild?.stock?.[i] : undefined;
      const item = stocked && (!c.powers?.length || c.powers.includes(stocked)) ? stocked : drawItem(sim, c, draw);
      sim.bag.push(item);
      sim.events.push({ type: "box", x: b.x, y: b.y, power: 1, item });
      return;
    }
    const r = draw();
    const listed = (c.powers ?? []).filter((p) => LEGACY_POWERS.includes(p));
    const all = listed.length ? listed : sim.multi ? LEGACY_POWERS : SOLO_POWERS;
    const kind = sim.lucky ? all.filter((p) => CATCH_UP.includes(p)) : [];
    const pool = kind.length && draw() < LUCKY ? kind : all;
    const item = pool[Math.floor(r * pool.length)];
    sim.bag.push(item);
    sim.events.push({ type: "box", x: b.x, y: b.y, power: 1, item });
  });

  if (sim.portalLock >= 0) {
    const pt = portalPoint(c, sim.portalLock);
    if (len(sim.x - pt.x, sim.y - pt.y) > 1.1) sim.portalLock = -1;
  }
  if (sim.z < 0.5)
    for (let i = 0; i < c.portals.length * 2; i++) {
      if (i === sim.portalLock || (i & 1 && c.portals[i >> 1].oneWay)) continue;
      const pt = portalPoint(c, i);
      if (len(sim.x - pt.x, sim.y - pt.y) < 0.6) {
        const out = i ^ 1;
        const to = portalPoint(c, out);
        sim.events.push({ type: "warp", x: pt.x, y: pt.y, power: 1 });
        sim.x = to.x;
        sim.y = to.y;
        sim.portalLock = out;
        const there = grade(c, to);
        tilt.x = there.x;
        tilt.y = there.y;
        sim.events.push({ type: "warp", x: to.x, y: to.y, power: 1 });
        const calmer = (sim.kit ?? 0) >= 2;
        if (calmer) {
          const v = len(sim.vx, sim.vy),
            most = Math.sqrt(2 * DECEL[groundAt(world, to)] * OUT_OF_PORTAL);
          if (v > most) {
            sim.vx *= most / v;
            sim.vy *= most / v;
          }
        }
        if (sim.live) {
          if (!calmer) sim.live.due.push({ x: to.x, y: to.y, r: 0.9, not: sim.id });
          sim.warps = (sim.warps ?? 0) + 1;
          if (sim.warps > MOST_WARPS) sim.vx = sim.vy = 0;
        }
        break;
      }
    }

  const cupR = CUP_R * sim.cupScale;
  let cup = c.cup;
  for (const k of c.cups ?? []) if (hyp(k.x - sim.x, k.y - sim.y) < hyp(cup.x - sim.x, cup.y - sim.y)) cup = k;
  const dx = cup.x - sim.x,
    dy = cup.y - sim.y;
  const d = hyp(dx, dy);
  const speed = hyp(sim.vx, sim.vy);
  const pullR = sim.era === 2 ? 6 : 4.5;
  if (sim.shot === "magnet" && d < pullR && d > 0.01 && sim.z < 0.2) {
    const f = 16 * (1 - d / pullR) + 3;
    sim.vx += (dx / d) * f * dt;
    sim.vy += (dy / d) * f * dt;
  }
  if (sim.z < 0.25 && d < cupR + 0.3 && d > 0.01) {
    sim.vx += (dx / d) * 6 * dt;
    sim.vy += (dy / d) * 6 * dt;
  }
  if (sim.z < 0.35 && d < cupR - sim.r * 0.45 && sim.r <= BALL_R) {
    const limit = sim.cupScale > 1 ? 16 : 11;
    if (speed < limit || (d < cupR * 0.45 && speed < limit * 1.35)) {
      sim.vx = sim.vy = sim.vz = 0;
      sim.z = 0;
      sim.shot = null;
      setMode(sim, "sunk");
      sim.events.push({ type: "sink", x: cup.x, y: cup.y, power: speed / limit });
      return;
    }
    if (sim.lipT === 0) {
      const cross = Math.sign(dx * sim.vy - dy * sim.vx) || 1;
      const turn = cross * 0.35;
      const cs = dcos(turn),
        sn = dsin(turn);
      const nvx = (sim.vx * cs - sim.vy * sn) * 0.78,
        nvy = (sim.vx * sn + sim.vy * cs) * 0.78;
      sim.vx = nvx;
      sim.vy = nvy;
      sim.lipT = 0.25;
      sim.events.push({ type: "lip", x: sim.x, y: sim.y, power: 1 });
    }
  }

  if (sim.rollT > 30) {
    sim.vx = sim.vy = 0;
    if (through && !(landable(world, sim) && clearOfBumpers(sim, c) && !c.movers.some((m) => inRun(sim, m)))) return unghost(sim);
    if (sim.kit && (sim.z > 0 || HAZARDS.includes(groundUnder(world, sim)))) return explode(sim);
    if (through) sim.shot = null;
    sim.rest = { x: sim.x, y: sim.y };
    if (sim.r !== BALL_R && sim.kit) sim.r = BALL_R;
    setMode(sim, "aim");
  }
}

function fireCannon(sim: Sim, k: Cannon) {
  sim.x = k.at.x + k.dir.x * k.r;
  sim.y = k.at.y + k.dir.y * k.r;
  sim.vx = k.dir.x * k.speed;
  sim.vy = k.dir.y * k.speed;
  sim.vz = k.lift;
  sim.z = 0.02;
  if (sim.kit) sim.flown = true;
  sim.onRamp = false;
  sim.ramp = -1;
  sim.events.push({ type: "launch", x: k.at.x, y: k.at.y, power: 1 });
}

function windOf(sim: Sim): Wind | null {
  if (sim.kit) return sim.gust ? { dir: sim.gust, strength: GUST } : null;
  for (const pt of sim.patches) if (pt.kind === "wind" && pt.dir && sim.t < pt.until) return { dir: pt.dir, strength: GUST };
  return null;
}
const windAhead = (sim: Sim): Wind | null => {
  const pt = sim.kit ? sim.patches.find((k) => k.kind === "wind" && k.dir && !k.shots?.[sim.id ?? ""]) : undefined;
  return pt?.dir ? { dir: pt.dir, strength: GUST } : null;
};
export const activeWind = (sim: Sim, c: Course) => windOf(sim) ?? windAhead(sim) ?? c.wind ?? null;

function launchPads(sim: Sim) {
  for (const pt of sim.patches) {
    if (pt.kind !== "pad" || !pt.dir || sim.t >= pt.until || !pt.uses || hyp(sim.x - pt.x, sim.y - pt.y) >= pt.r) continue;
    const along = sim.vx * pt.dir.x + sim.vy * pt.dir.y;
    if (along >= PAD.speed * 0.9) continue;
    sim.vx += pt.dir.x * (PAD.speed - along);
    sim.vy += pt.dir.y * (PAD.speed - along);
    if (--pt.uses <= 0) pt.until = -1;
    sim.events.push({ type: "launch", x: pt.x, y: pt.y, power: 0.7 });
  }
}

function bumpPlaced(sim: Sim) {
  for (const pt of sim.patches) {
    if (pt.kind !== "bumper" || sim.t >= pt.until || !pt.uses) continue;
    const dx = sim.x - pt.x,
      dy = sim.y - pt.y;
    const d = hyp(dx, dy);
    const R = pt.r + sim.r;
    if (d >= R || d <= 0) continue;
    if (sim.shot === "jumbo") {
      pt.uses = 0;
      pt.until = -1;
      sim.events.push({ type: "smash", x: pt.x, y: pt.y, power: 1 });
      continue;
    }
    const nx = dx / d,
      ny = dy / d;
    sim.x = pt.x + nx * R;
    sim.y = pt.y + ny * R;
    const vn = sim.vx * nx + sim.vy * ny;
    if (vn < 0) {
      sim.vx -= 2 * vn * nx;
      sim.vy -= 2 * vn * ny;
    }
    sim.vx += nx * PLACED_BUMPER.kick;
    sim.vy += ny * PLACED_BUMPER.kick;
    pt.uses--;
    if (pt.uses <= 0) pt.until = -1;
    else pt.r = placedBumperR(pt.uses);
    sim.events.push({ type: "bump", x: pt.x, y: pt.y, power: 1 });
  }
}

export function landable(world: World, p: Vec) {
  const c = world.course;
  if (p.x < 0 || p.y < 0 || p.x > c.w || p.y > c.h || HAZARDS.includes(groundAt(world, p))) return false;
  let inside = false;
  for (const g of c.greens) if (inPoly(p, g.poly)) inside = !inside;
  if (!inside && HAZARDS.includes(c.off)) return false;
  for (const s of nearSegs(world, p.x, p.y)) {
    const q = closest(p, s.a, s.b);
    if (hyp(p.x - q.x, p.y - q.y) < s.r + BALL_R * 0.6) return false;
  }
  for (const bl of c.blocks) if (!bl.roof && inPoly(p, bl.poly)) return false;
  for (const pr of c.props) if (pr.solid && hyp(p.x - pr.at.x, p.y - pr.at.y) < pr.r + BALL_R * 0.6) return false;
  return true;
}

function clearOfBumpers(sim: Sim, c: Course) {
  for (let i = 0; i < c.bumpers.length; i++)
    if (!sim.gone[i] && hyp(sim.x - c.bumpers[i].at.x, sim.y - c.bumpers[i].at.y) < c.bumpers[i].r + sim.r) return false;
  for (const pt of sim.patches)
    if (pt.kind === "bumper" && sim.t < pt.until && hyp(sim.x - pt.x, sim.y - pt.y) < pt.r + sim.r) return false;
  return true;
}

function unghost(sim: Sim) {
  sim.shot = null;
  sim.vx = sim.vy = sim.vz = 0;
  sim.z = 0;
  if (!sim.home) return hazard(sim, "void");
  sim.strokes++;
  explode(sim);
}

export function drawItem(sim: Sim, c: Course, draw: () => number): Power {
  const listed = (c.powers ?? []).filter((p) => POWERS.includes(p));
  const all = listed.length ? listed : POWERS;
  const odds = (sim.lucky ? BEHIND_ODDS : TIER_ODDS).map((w, tier) => (all.some((p) => tierOf(p, sim.kit) === tier) ? w : 0));
  let roll = draw() * odds.reduce((a, b) => a + b, 0),
    tier = 0;
  while (tier < odds.length - 1 && roll >= odds[tier]) roll -= odds[tier++];
  const inTier = all.filter((p) => tierOf(p, sim.kit) === tier);
  const leaning = sim.lucky ? inTier.filter((p) => SELF_HELP.includes(p) === !!sim.last) : [];
  const lean = draw() < LEANING;
  const pool = leaning.length && lean ? leaning : inTier.length ? inTier : all;
  return pool[Math.floor(draw() * pool.length)];
}

export function dartPath(world: World, from: Vec, dir: Vec, range: number): Vec[] {
  const pts: Vec[] = [{ x: from.x, y: from.y }];
  let dx = dir.x,
    dy = dir.y;
  let p = { x: from.x, y: from.y };
  let left = range,
    banks = 0;
  const stepLen = 0.05;
  while (left > 0) {
    const nx = p.x + dx * stepLen,
      ny = p.y + dy * stepLen;
    let hitN: Vec | null = null;
    for (const s of nearSegs(world, nx, ny)) {
      if (s.h < 0.3) continue;
      const q = closest({ x: nx, y: ny }, s.a, s.b);
      const ex = nx - q.x,
        ey = ny - q.y;
      const d = hyp(ex, ey);
      if (d < s.r + 0.08) {
        hitN = d > 0 ? { x: ex / d, y: ey / d } : { x: -dy, y: dx };
        break;
      }
    }
    if (hitN) {
      pts.push({ x: p.x, y: p.y });
      if (++banks > 1) return pts;
      const dot = dx * hitN.x + dy * hitN.y;
      dx -= 2 * dot * hitN.x;
      dy -= 2 * dot * hitN.y;
      continue;
    }
    p = { x: nx, y: ny };
    left -= stepLen;
  }
  pts.push(p);
  return pts;
}

export const phaseOf = (p: Power, kit?: number): Phase | undefined => (kit && p === "teleport" ? "before" : PHASES[p]);
export const tierOf = (p: Power, kit?: number): Rarity => (kit && p === "teleport" ? 2 : rarityOf(p));
export function usable(b: Sim & { turnShots?: number; ended?: boolean }, p: Power, turns: boolean, onTurn: boolean) {
  const ph = phaseOf(p, b.kit);
  if (!ph) return false;
  if (ph === "any") return b.mode === "aim" || b.mode === "roll";
  if ((turns && !onTurn) || b.ended) return false;
  const shot = (b.turnShots ?? 0) > 0;
  if (b.mode === "roll") return ph === "rolling" && b.z <= 0;
  if (b.mode === "sunk") return turns && ph === "both" && p !== "teleport" && p !== "pickpocket";
  if (b.mode !== "aim" || ph === "rolling") return false;
  if (!turns) return ph !== "after" || b.history.length > 0;
  if (ph === "before") return !shot;
  if (ph === "after") return shot && b.history.length > 0;
  return true;
}

export function portalPoint(c: Course, i: number): Vec {
  const p = c.portals[i >> 1];
  return i & 1 ? p.b : p.a;
}

export function preview(world: World, from: Vec, angle: number, power: number, ghost = false, through = false): Vec[] {
  const pts: Vec[] = [{ ...from }];
  let dx = dcos(angle),
    dy = dsin(angle);
  let left = 2.5 + power * 9;
  let p = { ...from };
  let bounces = 0;
  const stepLen = 0.06;
  while (left > 0) {
    const nx = p.x + dx * stepLen,
      ny = p.y + dy * stepLen;
    let hitN: Vec | null = null;
    for (const s of through ? [] : nearSegs(world, nx, ny)) {
      if (ghost && !s.rim) continue;
      const q = closest({ x: nx, y: ny }, s.a, s.b);
      const ex = nx - q.x,
        ey = ny - q.y;
      const d = hyp(ex, ey);
      if (d < s.r + BALL_R) {
        hitN = d > 0 ? { x: ex / d, y: ey / d } : { x: -dy, y: dx };
        break;
      }
    }
    if (hitN) {
      pts.push({ ...p });
      if (++bounces > 1) break;
      const dot = dx * hitN.x + dy * hitN.y;
      dx -= 2 * dot * hitN.x;
      dy -= 2 * dot * hitN.y;
      left = Math.min(left, 2.2);
      continue;
    }
    p = { x: nx, y: ny };
    left -= stepLen;
  }
  pts.push(p);
  return pts;
}

export const SCORE_NAMES: Record<number, string> = {
  [-3]: "Albatross",
  [-2]: "Eagle",
  [-1]: "Birdie",
  0: "Par",
  1: "Bogey",
  2: "Double bogey",
  3: "Triple bogey",
};
export function scoreName(strokes: number, par: number) {
  if (strokes === 1) return "Hole in one";
  return SCORE_NAMES[strokes - par] ?? `+${strokes - par}`;
}
