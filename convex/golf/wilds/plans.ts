import { v, type Vec } from "../engine";
import { datan2, hyp } from "../dmath";
import { capsule, disk, Frame, RHO, seg, segGap, type Board } from "./board";
import { LINKS as PIECES, ROOMS, trees, warp } from "./pieces";
import { SET_PIECES } from "./setpieces";

const LINKS = { ...PIECES, ...SET_PIECES };

export const FITS: Record<string, { gap: [number, number]; wide: number; pad?: number }> = {
  plank: { gap: [4, 16], wide: 1.6 },
  zigzag: { gap: [11, 18], wide: 6.6 },
  windmill: { gap: [10, 17], wide: 3.6 },
  ferry: { gap: [9, 18], wide: 2.6 },
  traffic: { gap: [8, 14], wide: 11.6 },
  crossing: { gap: [7, 14], wide: 5 },
  cannon: { gap: [13, 26], wide: 0, pad: 3.6 },
  tide: { gap: [8, 16], wide: 4.6 },
  doors: { gap: [8, 16], wide: 3 },
  spinner: { gap: [10, 16], wide: 5.6 },
  pistons: { gap: [8, 16], wide: 5.4 },
  forest: { gap: [11, 20], wide: 8 },
  bog: { gap: [9, 16], wide: 6.4 },
  maze: { gap: [9, 15.6], wide: 8.6 },
  pinball: { gap: [14, 21], wide: 9 },
  highway: { gap: [21, 29], wide: 12.5 },
  gatehouse: { gap: [14, 19], wide: 7.5 },
};
const TIGHT: Record<string, number> = { traffic: 4.6, bog: 4.4 };
const heading = (a: Vec, c: Vec) => (datan2(c.y - a.y, c.x - a.x) * 180) / Math.PI;
const far = (a: Vec, c: Vec) => hyp(a.x - c.x, a.y - c.y);

export function pickFor(b: Board, gap: number, rA: number, rB: number, room: (wide: number) => boolean, skip: string[] = []) {
  const open = b.biome.links.filter(([k]) => {
    const f = FITS[k];
    return (
      f &&
      !skip.includes(k) &&
      gap >= f.gap[0] &&
      gap <= f.gap[1] &&
      rA >= (f.pad ?? 0) &&
      rB >= (f.pad ?? 0) &&
      room(b.tight ? (TIGHT[k] ?? f.wide) : f.wide)
    );
  });
  let roll = b.rand.r() * open.reduce((a, [, n]) => a + n, 0);
  for (const [k, n] of open) if ((roll -= n) <= 0) return k;
  return null;
}
function join(b: Board, kind: string, A: Vec, C: Vec, rA: number, rC: number) {
  const D = far(A, C),
    legs = b.legs.length;
  LINKS[kind].build(b, new Frame(A, heading(A, C)), rA, D - rA - rC, D);
  if (b.legs.length === legs) b.leg(A, C, kind);
  if (FITS[kind].wide) b.foot(A, C, FITS[kind].wide);
  b.pieces.push(kind);
}

export function islands(b: Board): boolean {
  const { R, chance } = b.rand;
  const W = 56,
    H = 84;
  const nodes: { c: Vec; r: number }[] = [];
  for (let k = 0; k < 900 && nodes.length < 17; k++) {
    const c = v(R(-W / 2, W / 2), R(-H, 0)),
      r = R(3, 5.2);
    if (nodes.every((n) => far(n.c, c) > n.r + r + 7.5)) nodes.push({ c, r });
  }
  const n = nodes.length;
  const near = (i: number, j: number) => {
    const A = nodes[i],
      C = nodes[j],
      gap = far(A.c, C.c) - A.r - C.r;
    return gap < 18 && nodes.every((o, k) => k === i || k === j || seg(o.c, A.c, C.c) > o.r + 2.6);
  };
  const edges: [number, number][] = [];
  const pairs: [number, number][] = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (near(i, j)) pairs.push([i, j]);
  pairs.sort((x, y) => far(nodes[x[0]].c, nodes[x[1]].c) - far(nodes[y[0]].c, nodes[y[1]].c));
  for (const [i, j] of pairs)
    if (
      edges.every(([p, q]) =>
        p === i || p === j || q === i || q === j
          ? spread(nodes[i].c, nodes[j].c, nodes[p].c, nodes[q].c) > 0.62
          : segGap(nodes[i].c, nodes[j].c, nodes[p].c, nodes[q].c) > 5,
      )
    )
      edges.push([i, j]);
  const next = (i: number) => edges.flatMap(([p, q]) => (p === i ? [q] : q === i ? [p] : []));
  const start = nodes.reduce((a, o, i) => (o.c.y > nodes[a].c.y ? i : a), 0);
  let best: number[] = [];
  const goal = b.rand.pick([5, 6, 7]);
  for (let k = 0; k < 400; k++) {
    const way = [start];
    while (way.length <= goal) {
      const on = next(way[way.length - 1]).filter((x) => !way.includes(x));
      if (!on.length) break;
      way.push(b.rand.pick(on));
    }
    const reach = far(nodes[way[way.length - 1]].c, nodes[start].c) + way.length * 9;
    const was = best.length ? far(nodes[best[best.length - 1]].c, nodes[start].c) + best.length * 9 : 0;
    if (reach > was) best = way;
  }
  if (best.length < 5) return false;
  const live = new Set(best);
  for (let k = 0; k < 2; k++) for (const [p, q] of edges) if (live.has(p) !== live.has(q) && chance(0.75)) live.add(p).add(q);
  const ends = new Set([start, best[best.length - 1]]);
  for (const i of best) b.pad(nodes[i].c, nodes[i].r);
  for (const i of live) if (!best.includes(i)) b.spares.push({ c: nodes[i].c, r: nodes[i].r });
  for (const s of b.spares) b.foot(s.c, s.c, s.r);
  const free = (A: Vec, C: Vec) => (wide: number) =>
    b.feet.every((f) => {
      const mine = [f.a, f.b].some((x) => x === A || x === C);
      return mine || segGap(A, C, f.a, f.b) > wide + f.r + 1;
    });
  const warps = chance(0.55) ? b.rand.pick([2, 3, best.length - 2]) : -1;
  for (let k = 1; k < best.length; k++) {
    const A = nodes[best[k - 1]],
      C = nodes[best[k]];
    if (k === warps && A.r > 3.3 && C.r > 3.2) {
      const back = heading(A.c, nodes[best[k - 2]].c),
        on = heading(C.c, nodes[best[k + 1]]?.c ?? v(C.c.x, C.c.y - 1));
      const deg = Array.from({ length: 24 }, (_, i) => i * 15).find((d) => apart(d, back) > 65 && apart(d + 180, on) > 65);
      if (deg !== undefined) {
        warp(b, A.c, A.r, C.c, deg);
        b.pieces.push("portal");
        continue;
      }
    }
    const gap = far(A.c, C.c) - A.r - C.r;
    const kind = pickFor(b, gap, A.r, C.r, free(A.c, C.c), b.pieces.slice(-1)) ?? pickFor(b, gap, A.r, C.r, free(A.c, C.c)) ?? "plank";
    join(b, kind, A.c, C.c, A.r, C.r);
  }
  const main = b.legs.slice(),
    seen = b.pads.slice();
  for (const [p, q] of edges) {
    const i = best.indexOf(p),
      j = best.indexOf(q);
    if ((i >= 0 && j >= 0 && Math.abs(i - j) === 1) || !live.has(p) || !live.has(q)) continue;
    if (ends.has(p) && ends.has(q)) continue;
    const A = nodes[p],
      C = nodes[q];
    if (!free(A.c, C.c)(1.4)) continue;
    const hw = R(0.7, 1);
    b.strip(A.c, C.c, hw, false, "plank");
    b.zones.push({ kind: b.biome.plank, poly: new Frame(A.c, heading(A.c, C.c)).rect(A.r - 0.6, far(A.c, C.c) - C.r + 0.6, -hw, hw) });
    b.foot(A.c, C.c, 1.4);
  }
  b.legs = main;
  b.pads = seen;
  for (const s of b.spares) {
    b.land(disk(s.c, s.r * 0.9), chance(b.biome.rail), "pad");
    b.land(disk(new Frame(s.c, R(0, 360)).at(s.r * 0.4), s.r * 0.6), false, "pad");
  }
  return true;
}
const apart = (a: number, c: number) => Math.abs(((((a - c) % 360) + 540) % 360) - 180);
const spread = (a: Vec, c: Vec, p: Vec, q: Vec) => {
  const shared = a === p || a === q ? a : c;
  const x = shared === a ? c : a,
    y = shared === p ? q : p;
  const ux = x.x - shared.x,
    uy = x.y - shared.y,
    wx = y.x - shared.x,
    wy = y.y - shared.y;
  const cos = (ux * wx + uy * wy) / (hyp(ux, uy) * hyp(wx, wy) || 1);
  return 1 - cos;
};

export function spiral(b: Board): boolean {
  b.tight = true;
  const { R, pick } = b.rand;
  const sides = pick([4, 5, 5, 6]),
    way = pick([-1, 1]),
    pitch = R(11, 13),
    r0 = R(23, 26),
    a0 = pick([90, 60, 120]);
  const pts: Vec[] = [];
  for (let k = 0; ; k++) {
    const r = r0 - (pitch * k) / sides;
    if (r < pitch * 0.75) break;
    pts.push(new Frame(v(0, 0), a0 + (way * k * 360) / sides).at(r));
  }
  pts.push(v(0, 0));
  const pads = pts.map((c, i) => ({ c, r: i === pts.length - 1 ? 3.6 : i ? R(2.4, 2.9) : 3.2 }));
  for (const p of pads) b.pad(p.c, p.r, "disk");
  for (let i = 1; i < pads.length; i++) {
    const A = pads[i - 1],
      C = pads[i];
    const gap = far(A.c, C.c) - A.r - C.r;
    const kind = pickFor(b, gap, A.r, C.r, (wide) => wide > 0 && wide <= 4.6, b.pieces.slice(-1)) ?? "plank";
    join(b, kind, A.c, C.c, A.r, C.r);
  }
  return true;
}

const LAND = ["trees", "sand", "puddle", "hill", "bumpers"];
export function mega(b: Board): boolean {
  const { R, pick, chance } = b.rand;
  const count = pick([9, 10, 11, 12]);
  const pts: Vec[] = [v(0, 0)];
  let deg = -90,
    swing = pick([-1, 1]);
  const lo = v(0, 0),
    hi = v(0, 0);
  while (pts.length <= count) {
    const from = pts[pts.length - 1];
    let put = false;
    for (let k = 0; k < 60 && !put; k++) {
      const d = pts.length === 1 ? deg : deg + pick([20, 35, 50, 70, 90, 110]) * (k > 25 ? pick([-1, 1]) : swing);
      const to = new Frame(from, d).at(R(22, 40));
      const x0 = Math.min(lo.x, to.x),
        x1 = Math.max(hi.x, to.x),
        y0 = Math.min(lo.y, to.y),
        y1 = Math.max(hi.y, to.y);
      if (x1 - x0 > 125 || y1 - y0 > 165) continue;
      if (pts.some((_, i) => i && i < pts.length - 1 && segGap(from, to, pts[i - 1], pts[i]) < 19)) continue;
      lo.x = x0;
      hi.x = x1;
      lo.y = y0;
      hi.y = y1;
      pts.push(to);
      deg = d;
      if (chance(0.75)) swing *= -1;
      put = true;
    }
    if (!put) {
      if (pts.length > 7) break;
      return false;
    }
  }
  const wide = pts.slice(1).map(() => R(9, 15));
  const lines = pts.slice(1).map((p, i): [Vec, Vec] => [pts[i], p]);
  lines.forEach(([a, c], i) => {
    b.land(capsule(a, c, wide[i], wide[Math.min(i + 1, wide.length - 1)]), false, "land");
    const fr = new Frame(a, heading(a, c)),
      L = far(a, c);
    for (let k = 0; k < 4; k++) b.land(disk(fr.at(R(0, L), R(-1.1, 1.1) * wide[i]), R(5, 10)), false, "land");
  });
  const clear = (p: Vec, r: number) => lines.every(([a, c]) => seg(p, a, c) > r + RHO + 0.9);
  const rivers = lines.map(([a, c], i) => {
    const L = far(a, c);
    if (i === 0 || L < 25 || !chance(0.62)) return null;
    const gap = R(9, Math.min(17, L - 12)),
      fr = new Frame(a, heading(a, c)),
      hw = wide[i] + 14,
      m = L * R(0.45, 0.55);
    if (lines.some(([p, q], j) => j !== i && segGap(fr.at(m, -hw), fr.at(m, hw), p, q) < gap / 2 + 3.5)) return null;
    return { gap, rA: m - gap / 2, fr, hw, L };
  });
  for (const q of rivers) if (q) b.carve(capsule(q.fr.at(q.rA + q.gap / 2, -q.hw), q.fr.at(q.rA + q.gap / 2, q.hw), q.gap / 2, q.gap / 2));
  let holes = 0;
  for (let k = 0; k < 1200 && holes < 30; k++) {
    const [a, c] = pick(lines);
    const p = new Frame(a, heading(a, c)).at(R(0, far(a, c)), R(-20, 20)),
      r = R(2, 6);
    if (!clear(p, r) || b.on(p) < 0.5 || b.taken.some((t) => far(t.c, p) < t.r + r + 2.4)) continue;
    b.carve(disk(p, r));
    b.carve(disk(new Frame(p, R(0, 360)).at(r * 0.7), r * 0.6));
    if (!clear(new Frame(p, 0).at(0), r * 1.3 + 0.2)) {
      b.lands.splice(-2, 2);
      continue;
    }
    b.take(p, r * 1.2);
    holes++;
  }
  lines.forEach(([a, c], i) => {
    const q = rivers[i],
      before = b.legs.length;
    b.pads.push({ c: a, r: 4 });
    if (q) {
      const kind = pickFor(b, q.gap, 9, 9, (w) => w > 0 && w < (b.biome.key === "city" ? 13 : 9.5), b.pieces.slice(-2)) ?? "plank";
      LINKS[kind].build(b, q.fr, q.rA, q.gap, q.L);
      b.pieces.push(kind);
    }
    if (b.legs.length === before) b.leg(a, c, q ? "crossing" : "fairway");
    for (const x of [b.legs[b.legs.length - 1].to]) if (far(x, c) > 0.01) b.leg(x, c, "fairway");
  });
  b.pads.push({ c: pts[pts.length - 1], r: 4 });
  b.scale = 1.9;
  const kinds = b.biome.rooms.flatMap(([k, n]) => Array.from({ length: n }, () => k)).concat(LAND);
  for (let k = 0; k < 260; k++) {
    const [a, c] = pick(lines);
    const p = new Frame(a, heading(a, c)).at(R(0, far(a, c)), R(-17, 17));
    const kind = pick(kinds);
    if (kind === "trees") trees(b, new Frame(p, 0), -4, 4, 4, pick([3, 5, 8]));
    else if (ROOMS[kind](b, { c: p, r: 5 }) && !b.pieces.includes(kind)) b.pieces.push(kind);
  }
  return true;
}
