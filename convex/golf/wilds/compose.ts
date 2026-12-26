import { calm, CHECK_R, compile, standable, v, type Course, type Power, type Vec } from "../engine";
import { hyp } from "../dmath";
import { scaleOf } from "../live";
import { mix } from "../field";
import { Board, box, disk, Frame, seg, toCourse } from "./board";
import type { Leg } from "../wild";
import { WILD_BIOMES } from "./biomes";
import { LINKS as PIECES, ROOMS, warp } from "./pieces";
import { clouds, twist } from "./twists";
import { proveSkips, type Proven } from "./skips";
import { islands, mega, spiral } from "./plans";
import { SET_PIECES } from "./setpieces";

const LINKS = { ...PIECES, ...SET_PIECES };

const WIDE: Record<string, number> = {
  plank: 1.6,
  zigzag: 6.6,
  windmill: 3.6,
  ferry: 2.6,
  crossing: 5,
  cannon: 0,
  tide: 4.6,
  doors: 3,
  spinner: 5.6,
  pistons: 5.4,
  forest: 8,
  bog: 6.4,
  maze: 8.6,
  pinball: 9,
  highway: 0,
  gatehouse: 7.5,
};
const ROAD_W: Record<string, number> = { traffic: 11, highway: 12.5 };
const weighted = (b: Board, list: [string, number][], skip: string[] = []) => {
  const open = list.filter(([k]) => !skip.includes(k));
  let roll = b.rand.r() * open.reduce((a, [, n]) => a + n, 0);
  for (const [k, n] of open) if ((roll -= n) <= 0) return k;
  return open[open.length - 1][0];
};

export type Shape = { links: number; w: number; h: number; pad: [number, number] };
export type Draft = { course: Course; legs: Leg[]; board: Board; pieces: string[]; skips: Proven[] };

function route(b: Board, shape: Shape): boolean {
  const { R, chance, pick } = b.rand;
  let at = v(0, 0),
    deg = -90 + (b.biome.turns.length > 2 ? R(-1, 1) * 20 : 0),
    r = R(3.2, 4);
  if (b.biome.turns.length <= 2) deg = -90;
  b.pad(at, r, pick(["disk", "box"]));
  const lo = v(0, 0),
    hi = v(0, 0);
  let swing = pick([-1, 1]);
  const habit = pick(["weave", "weave", "spiral", "wander"]);
  for (let i = 1; i <= shape.links; i++) {
    b.step = i;
    let done = false;
    if (b.warps ? i % 2 === 0 : i > 1 && i < shape.links && chance(0.12)) {
      const rB = i === shape.links ? R(4, 5) : R(3.4, shape.pad[1]);
      for (let k = 0; k < 80 && !done && r > 3.1; k++) {
        const B = v(R(lo.x - 12, hi.x + 12), R(lo.y - 16, hi.y + 6));
        const x0 = Math.min(lo.x, B.x - rB),
          x1 = Math.max(hi.x, B.x + rB),
          y0 = Math.min(lo.y, B.y - rB),
          y1 = Math.max(hi.y, B.y + rB);
        if (x1 - x0 > shape.w || y1 - y0 > shape.h || !b.feet.every((q) => seg(B, q.a, q.b) > q.r + rB + 3.5)) continue;
        const d = deg + pick([-30, 0, 30]);
        b.pad(B, rB);
        warp(b, at, r, B, d);
        b.pieces.push("portal");
        Object.assign(lo, { x: x0, y: y0 });
        Object.assign(hi, { x: x1, y: y1 });
        at = B;
        r = rB;
        deg = R(0, 24) * 15;
        done = true;
      }
      if (done) continue;
    }
    for (let k = 0; k < 40 && !done; k++) {
      const kind = i === 1 && k < 10 ? weighted(b, b.biome.links.slice(0, 4), []) : weighted(b, b.biome.links, b.pieces.slice(-1));
      const link = LINKS[kind];
      const turn = i === 1 ? 0 : pick(b.biome.turns);
      const way = habit === "wander" ? pick([-1, 1]) : swing;
      const d = deg + turn * (k > 20 ? pick([-1, 1]) : way);
      const gap = link.reach(b),
        rB = i === shape.links ? R(3.8, 5) : R(...shape.pad);
      const fr = new Frame(at, d);
      const B = fr.at(r + gap + rB);
      const x0 = Math.min(lo.x, B.x - rB),
        x1 = Math.max(hi.x, B.x + rB),
        y0 = Math.min(lo.y, B.y - rB),
        y1 = Math.max(hi.y, B.y + rB);
      if (x1 - x0 > shape.w || y1 - y0 > shape.h) continue;
      if (kind === "cannon" && r < 3.6) continue;
      if (!b.roomFor(B, B, rB + 0.4)) continue;
      if (ROAD_W[kind]) {
        const m = r + gap / 2,
          w = ROAD_W[kind];
        if (!b.roomFor(fr.at(m, -w), fr.at(m, w), gap / 2 + 0.6, 1.2)) continue;
        b.foot(fr.at(m, -w), fr.at(m, w), gap / 2 + 0.6);
      } else if (WIDE[kind]) {
        if (!b.roomFor(at, B, WIDE[kind])) continue;
        b.foot(at, B, WIDE[kind]);
      }
      const legs = b.legs.length;
      b.pad(B, rB);
      link.build(b, fr, r, gap, r + gap + rB);
      if (b.legs.length === legs) b.leg(at, B, kind);
      b.pieces.push(kind);
      lo.x = x0;
      lo.y = y0;
      hi.x = x1;
      hi.y = y1;
      at = B;
      r = rB;
      deg = d;
      if (habit === "weave" || chance(0.15)) swing *= -1;
      done = true;
    }
    if (!done) return i > Math.max(2, shape.links * 0.6);
  }
  return true;
}

type Hop = { A: Spot; B: Spot; gain: number; gap: number; leaves: number; lands: number };
type Spot = { c: Vec; r: number };
const SHORE = { off: 3.4, on: 4.6, legs: 3, step: 0.5 };
function shores(b: Board): Hop[] {
  const out: Hop[] = [];
  const rolls = b.legs.flatMap((g, i) => (g.kind === "roll" ? [i] : []));
  const U = [0.1, 0.3, 0.5, 0.7, 0.9];
  const along = (i: number, u: number) =>
    v(b.legs[i].from.x + (b.legs[i].to.x - b.legs[i].from.x) * u, b.legs[i].from.y + (b.legs[i].to.y - b.legs[i].from.y) * u);
  for (let m = 1; m < rolls.length; m++)
    for (let n = m + SHORE.legs; n < rolls.length; n++) {
      let best: Hop | null = null;
      for (const x of U)
        for (const y of U) {
          const P = along(rolls[m], x),
            Q = along(rolls[n], y),
            L = hyp(Q.x - P.x, Q.y - P.y);
          if (L > 46 || L < 10) continue;
          const at = (d: number) => v(P.x + ((Q.x - P.x) * d) / L, P.y + ((Q.y - P.y) * d) / L);
          let edge = -1,
            back = -1,
            broken = false;
          for (let d = 0; d <= L && !broken; d += SHORE.step) {
            const wet = b.on(at(d)) < 0;
            if (wet && edge < 0) edge = d;
            else if (!wet && edge >= 0 && back < 0) back = d;
            else if (wet && back >= 0) broken = true;
          }
          const gap = back - edge;
          if (broken || back < 0 || edge < SHORE.off || L - back < SHORE.on || gap < 3 || gap > 14 || (best && best.gap <= gap)) continue;
          const A = at(edge - SHORE.off),
            B = at(back + SHORE.on);
          if (b.on(A) < 1.2 || b.on(B) < 1.6) continue;
          best = {
            A: { c: A, r: SHORE.off },
            B: { c: B, r: SHORE.on },
            gap,
            gain: (n - m) / rolls.length,
            leaves: rolls[m],
            lands: rolls[n],
          };
        }
      if (best) out.push(best);
    }
  return out;
}

function shortcuts(b: Board, most: number, mega: boolean) {
  const total = b.legs.reduce((a, g) => a + hyp(g.to.x - g.from.x, g.to.y - g.from.y), 0);
  const runTo: number[] = [];
  let run = 0,
    k = 0;
  for (const pad of b.pads) {
    while (k < b.legs.length && hyp(b.legs[k].from.x - pad.c.x, b.legs[k].from.y - pad.c.y) > 0.01) {
      run += hyp(b.legs[k].to.x - b.legs[k].from.x, b.legs[k].to.y - b.legs[k].from.y);
      k++;
    }
    runTo.push(run);
  }
  const at0 = (p: Vec) => b.legs.findIndex((g) => hyp(g.from.x - p.x, g.from.y - p.y) < 0.01);
  const found: Hop[] = mega ? shores(b) : [];
  for (let i = 1; i < b.pads.length && !mega; i++)
    for (let j = i + 2; j < b.pads.length; j++) {
      const A = b.pads[i],
        B = b.pads[j];
      const gap = hyp(A.c.x - B.c.x, A.c.y - B.c.y) - A.r - B.r;
      const gain = (runTo[j] - runTo[i]) / total;
      const others = b.pads.filter((_, n) => n !== i && n !== j);
      if (gap < 1.5 || gap > 17 || others.some((o) => seg(o.c, A.c, B.c) < o.r + 1.4)) continue;
      const lands = at0(B.c);
      found.push({ A, B, gain, gap, leaves: at0(A.c), lands: lands < 0 ? b.legs.length : lands });
    }
  found.sort((x, y) => y.gain - x.gain);
  const used: Vec[] = [];
  const near = mega ? 16 : 0.01;
  let put = 0;
  for (const s of found) {
    if (put >= most) break;
    const { A, B } = s;
    if (used.some((q) => [A.c, B.c].some((k) => hyp(k.x - q.x, k.y - q.y) < near))) continue;
    const L = hyp(B.c.x - A.c.x, B.c.y - A.c.y);
    const f = v((B.c.x - A.c.x) / L, (B.c.y - A.c.y) / L),
      l = v(f.y, -f.x);
    const at = (d: number, o = 0) => v(A.c.x + f.x * d + l.x * o, A.c.y + f.y * d + l.y * o);
    const free = (r: number) =>
      b.feet.every(
        (q) => q.a === A.c || q.a === B.c || q.b === A.c || q.b === B.c || gapTo(at(A.r), at(L - B.r), q.a, q.b) > r + q.r + 0.6,
      );
    const kinds: string[] = [];
    if (s.gap < 7.2 && (b.biome.off === "water" || b.biome.off === "lava")) kinds.push("freeze", "freeze", "freeze", "freeze");
    if (free(2.6) && s.gap > 5) kinds.push("jumbo");
    if (s.gap > 6 && s.gap < 14) kinds.push("ramp", "ramp", "ramp");
    if (s.gap < 13) kinds.push("jump", "jump");
    if (!kinds.length) continue;
    const kind = b.rand.pick(kinds);
    if (kind === "ramp") {
      const p = at(A.r - 1.7);
      const poly = [at(A.r - 2.7, -1), at(A.r - 0.7, -1), at(A.r - 0.7, 1), at(A.r - 2.7, 1)];
      if (!b.offLine(p, 1.4) || b.busy(p, 1.4)) continue;
      b.zones.push({ kind: "ramp", poly, dir: f, lift: 0.5 });
      b.take(p, 1.6);
      openRail(b, at(A.r - 0.2));
      b.signs.push({ spot: at(A.r + 0.6), item: "rocket", dir: f });
    } else if (kind === "jumbo") {
      const mid = L / 2 + (A.r - B.r) / 2;
      b.strip(at(A.r - 1), at(L - B.r + 1), 1.5, false, "plank");
      b.land(box(at(mid - 1.9), at(mid + 1.9), 2.4, 0, 0), true, "dam");
      for (const [d, row] of [
        [-1, 1],
        [1, 0],
      ] as const)
        for (let o = -1; o <= 1; o++) {
          const q = at(mid + d, o * 1.75 + (row ? 0 : 0));
          b.bumpers.push({ at: q, r: 0.68, kick: 6 });
        }
      b.take(at(mid), 3);
      b.foot(at(A.r), at(L - B.r), 2.4);
      b.signs.push({ spot: at(A.r - 0.8), item: "jumbo", dir: f });
    } else b.signs.push({ spot: at(A.r - 0.9), item: kind === "freeze" ? "freeze" : "jump", dir: f });
    if (!b.offLine(b.signs.at(-1)!.spot, 0) && kind !== "jumbo") {
      b.signs.pop();
      continue;
    }
    b.skips.push({
      item: b.signs[b.signs.length - 1].item,
      from: A.c,
      to: B.c,
      rA: A.r,
      rB: B.r,
      leaves: s.leaves,
      lands: s.lands,
    });
    used.push(A.c, B.c);
    put++;
  }
}
const gapTo = (a: Vec, c: Vec, p: Vec, q: Vec) => Math.min(seg(a, p, q), seg(c, p, q), seg(p, a, c), seg(q, a, c));
function openRail(b: Board, p: Vec) {
  b.cuts.push(disk(p, 0.01));
}

const NEAR = { r: [0.5, 0.8], hug: 0.12 };
function ricochets(b: Board, often: number) {
  const put = (p: Vec) => {
    if (!b.rand.chance(often)) return;
    const r = b.rand.R(NEAR.r[0], NEAR.r[1]);
    if (!b.fits(p, r, NEAR.hug) || b.bumpers.some((o) => hyp(o.at.x - p.x, o.at.y - p.y) < o.r + r + 1)) return;
    b.bumpers.push({ at: p, r, kick: 5 + b.fierce });
    b.take(p, r + 0.1);
  };
  const near = (p: Vec) => b.pads.find((k) => hyp(k.c.x - p.x, k.c.y - p.y) < 0.01)?.r ?? 0;
  for (const g of b.legs) {
    if (g.kind !== "roll") continue;
    const L = hyp(g.to.x - g.from.x, g.to.y - g.from.y);
    const f = v((g.to.x - g.from.x) / L, (g.to.y - g.from.y) / L);
    const spot = (from: Vec, d: number, o: number) => v(from.x + f.x * d - f.y * o, from.y + f.y * d + f.x * o);
    const rA = near(g.from),
      rB = near(g.to);
    for (const o of [-1, 1]) {
      if (rA) put(spot(g.from, rA * 0.62, o * 1.95));
      if (rB) {
        put(spot(g.to, rB * 0.7, o * 0.75));
        put(spot(g.to, -rB * 0.25, o * 2.1));
      }
    }
  }
}

function furnish(b: Board, most: number) {
  for (const pad of [...b.pads, ...b.spares]) {
    const n = b.rand.pick([1, 2, 2, 3].slice(0, most + 1));
    for (let k = 0; k < n; k++) {
      const kind = weighted(b, b.biome.rooms);
      if (ROOMS[kind](b, pad)) b.pieces.push(kind);
    }
  }
}

const BOXED = { often: 0.85, shares: [0.82, 0.18, 0.5, 0.66, 0.34, 0.74, 0.26, 0.42, 0.58], room: 0.9, fewest: 5 };
function boxes(b: Board) {
  const rolls = b.legs.filter((g) => g.kind === "roll");
  boxesAlong(
    b,
    rolls.filter(() => b.rand.chance(BOXED.often)),
  );
  for (const g of rolls) if (b.boxes.length < BOXED.fewest) boxesAlong(b, [g]);
  for (const pad of [...b.pads, ...b.spares])
    for (let k = 0; k < 24 && b.boxes.length < BOXED.fewest; k++) {
      const p = new Frame(pad.c, k * 45).at(pad.r * (0.7 - 0.25 * Math.floor(k / 8)));
      if (boxFits(b, p, 0.4) && !b.boxes.some((q) => hyp(q.x - p.x, q.y - p.y) < 2.2)) b.boxes.push(p);
    }
}
const BOX_GROUND = ["stone", "bridge", "powder", "ice", "sand", "snow", "road"];
const boxFits = (b: Board, p: Vec, room: number) =>
  b.on(p) >= BOXED.room && !b.busy(p, room) && !b.zones.some((z) => !BOX_GROUND.includes(z.kind) && gapPoly(p, z.poly));

function boxesAlong(b: Board, legs: Leg[]) {
  for (const g of legs) {
    const L = hyp(g.to.x - g.from.x, g.to.y - g.from.y);
    for (const share of BOXED.shares) {
      const p = v(g.from.x + (g.to.x - g.from.x) * share, g.from.y + (g.to.y - g.from.y) * share);
      if (L < 5 || b.boxes.some((q) => hyp(q.x - p.x, q.y - p.y) < 5) || !boxFits(b, p, 0.6)) continue;
      const side = v(-(g.to.y - g.from.y) / L, (g.to.x - g.from.x) / L);
      for (const o of [-1.5, 0, 1.5]) {
        const q = v(p.x + side.x * o, p.y + side.y * o);
        if (b.on(q) > 0.9 && !b.busy(q, 0.5)) b.boxes.push(q);
      }
      break;
    }
  }
}
const gapPoly = (p: Vec, poly: Vec[]) => {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i],
      c = poly[j];
    if (a.y > p.y !== c.y > p.y && p.x < ((c.x - a.x) * (p.y - a.y)) / (c.y - a.y) + a.x) hit = !hit;
    if (seg(p, a, c) < 0.8) return true;
  }
  return hit;
};

const EVERY = 2;
const EVERY_ON_MEGA = 1;
function checkpoints(c: Course, legs: Leg[]): Vec[] {
  const w = compile(c),
    out: Vec[] = [],
    every = scaleOf(c) > 1 ? EVERY_ON_MEGA : EVERY;
  let since = 0;
  legs.forEach((g, i) => {
    if (i && legs[i - 1].kind !== "ride" && g.kind === "roll" && since >= every) {
      const early = legs.slice(0, i - 1).some((o) => o.kind === "roll" && seg(g.from, o.from, o.to) < CHECK_R + 0.5);
      const late = every > EVERY_ON_MEGA && i >= legs.length - 1;
      if (!early && !late && calm(w, g.from) && standable(w, g.from)) {
        out.push(v(g.from.x, g.from.y));
        since = 0;
      }
    }
    if (g.kind === "roll") since++;
  });
  return out;
}

export type Plan = "trail" | "islands" | "spiral" | "mega" | "warp";
const TRAIL: Shape = { links: 5, w: 58, h: 88, pad: [3, 5] };
const LAY: Record<Plan, (b: Board) => boolean> = {
  trail: (b) => route(b, TRAIL),
  warp: (b) => {
    b.warps = true;
    return route(b, { ...TRAIL, links: 7 });
  },
  islands,
  spiral,
  mega,
};

function holesInSpace(b: Board, most: number) {
  const run: number[] = [0];
  b.legs.forEach((g) => run.push(run[run.length - 1] + hyp(g.to.x - g.from.x, g.to.y - g.from.y)));
  const at0 = (p: Vec) => b.legs.findIndex((g) => hyp(g.from.x - p.x, g.from.y - p.y) < 0.01);
  for (let k = 0, put = 0; k < 60 && put < most && b.pads.length > 4; k++) {
    const i = b.rand.pick(b.pads.slice(1, -3).map((_, n) => n + 1));
    const j = i + b.rand.pick([2, 3]);
    if (j >= b.pads.length - 1) continue;
    const A = b.pads[i],
      B = b.pads[j];
    const leaves = at0(A.c),
      lands = at0(B.c);
    if (leaves < 0 || lands <= leaves) continue;
    const mouth = new Frame(A.c, b.rand.R(0, 360)).at(b.rand.R(2.2, Math.max(2.3, A.r - 0.9)));
    const deg = b.rand.R(0, 360);
    const exit = new Frame(B.c, deg).at(-Math.max(1.9, B.r - 1.6));
    if (!b.fits(mouth, 0.7, 0.2) || !b.fits(exit, 0.5, 0.3)) continue;
    b.portals.push({ a: mouth, b: exit, oneWay: true, hue: b.portals.length });
    b.take(mouth, 1.2);
    b.take(exit, 1.2);
    b.skips.push({ item: "portal", from: A.c, to: B.c, rA: A.r, rB: B.r, leaves, lands, mouth });
    put++;
  }
}

const SHELF = [0.5, 0.35, 0.65, 0.8, 0.2];
function stockBoxes(c: Course, legs: Leg[], skips: Proven[]) {
  const w = compile(c),
    stock: Record<string, Power> = {};
  const signed = skips.filter((q): q is Proven & { item: Power } => {
    if (q.item === "portal") return false;
    for (let i = q.leaves - 1; i >= 0; i--) {
      const g = legs[i];
      if (g.kind !== "roll") continue;
      for (const u of SHELF) {
        const p = v(g.from.x + (g.to.x - g.from.x) * u, g.from.y + (g.to.y - g.from.y) * u);
        const near = c.boxes.findIndex((o) => hyp(o.x - p.x, o.y - p.y) < 0.7);
        if (near >= 0 && !stock[near]) {
          stock[near] = q.item;
          return true;
        }
        if (!standable(w, p) || c.boxes.some((o) => hyp(o.x - p.x, o.y - p.y) < 2)) continue;
        stock[c.boxes.push(p) - 1] = q.item;
        return true;
      }
    }
    return false;
  });
  c.wild!.stock = stock;
  return signed;
}

export function draft(seed: number, key: string, plan: Plan, fierce: number): Draft | null {
  const biome = WILD_BIOMES.find((x) => x.key === key)!;
  for (let k = 0; k < 6; k++) {
    const b = new Board(biome, mix(seed, k, 11, WILD_BIOMES.indexOf(biome)), fierce);
    if (!LAY[plan](b)) continue;
    shortcuts(b, plan === "spiral" || plan === "mega" ? 4 : 3, plan === "mega");
    holesInSpace(b, plan === "mega" ? 2 : 1);
    twist(b, plan);
    b.wild.scale = plan === "mega" ? 2 : 1;
    if (plan !== "mega") ricochets(b, 0.8);
    if (plan !== "mega") furnish(b, plan === "spiral" ? 1 : 3);
    boxes(b);
    clouds(b, plan);
    const course = toCourse(b, `wild-${plan}-${key}-${seed}`, biome.names[0][0]);
    const proven = proveSkips(course, b.legs, b.skips);
    const signed = stockBoxes(course, b.legs, proven);
    const skips = proven.filter((q) => q.item === "portal" || signed.some((o) => o === q));
    const items = b.skips.filter((q) => q.item !== "portal");
    course.wild!.signs = course.wild!.signs?.filter((_, i) => signed.some((q) => q.from === items[i].from));
    course.checkpoints = checkpoints(course, b.legs);
    return {
      course,
      legs: b.legs,
      board: b,
      pieces: [...b.pieces, ...skips.map((q) => `${q.item} skips ${Math.round(q.share * 100)}%`)],
      skips,
    };
  }
  return null;
}
