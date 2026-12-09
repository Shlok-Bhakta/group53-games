import { closest, rng, v, type Bumper, type Vec, type Wall, type Zone } from "./engine";
import { hyp } from "./dmath";

export type Rand = {
  r: () => number;
  R: (a: number, b: number) => number;
  pick: <T>(xs: readonly T[]) => T;
  chance: (p: number) => boolean;
};
export const randOf = (seed: number): Rand => {
  const r = rng(seed);
  return { r, R: (a, b) => a + r() * (b - a), pick: (xs) => xs[Math.floor(r() * xs.length)], chance: (p) => r() < p };
};
export const mix = (...n: number[]) => {
  let h = 2166136261;
  for (const x of n) h = Math.imul(h ^ (x >>> 0), 16777619) >>> 0;
  return h >>> 0;
};

export const G = 0.25;
type Sdf = (x: number, y: number) => number;
export class Field {
  readonly a: Float32Array;
  constructor(
    readonly x0: number,
    readonly y0: number,
    readonly nx: number,
    readonly ny: number,
  ) {
    this.a = new Float32Array(nx * ny).fill(-99);
  }
  apply(bb: [number, number, number, number], f: Sdf, cut = false) {
    const i0 = Math.max(0, Math.floor((bb[0] - 1 - this.x0) / G)),
      i1 = Math.min(this.nx - 1, Math.ceil((bb[2] + 1 - this.x0) / G));
    const j0 = Math.max(0, Math.floor((bb[1] - 1 - this.y0) / G)),
      j1 = Math.min(this.ny - 1, Math.ceil((bb[3] + 1 - this.y0) / G));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const k = j * this.nx + i,
          d = f(this.x0 + i * G, this.y0 + j * G);
        this.a[k] = cut ? Math.min(this.a[k], -d) : Math.max(this.a[k], d);
      }
  }
}

export function box(a: Vec, b: Vec, hw: number, ea: number, eb: number, round = 0): { bb: [number, number, number, number]; f: Sdf } {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    L = hyp(dx, dy) || 1e-9;
  const ux = dx / L,
    uy = dy / L;
  const half = (L + ea + eb) / 2,
    mid = (eb - ea) / 2 + L / 2;
  const f: Sdf = (x, y) => {
    const px = x - a.x,
      py = y - a.y;
    const qx = Math.abs(px * ux + py * uy - mid) - (half - round),
      qy = Math.abs(-px * uy + py * ux) - (hw - round);
    return -(hyp(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - round);
  };
  const r = Math.max(hw, ea, eb) + 1;
  return { bb: [Math.min(a.x, b.x) - r, Math.min(a.y, b.y) - r, Math.max(a.x, b.x) + r, Math.max(a.y, b.y) + r], f };
}
export const disk = (c: Vec, rad: number): { bb: [number, number, number, number]; f: Sdf } => ({
  bb: [c.x - rad, c.y - rad, c.x + rad, c.y + rad],
  f: (x, y) => rad - hyp(x - c.x, y - c.y),
});
export const capsule = (a: Vec, b: Vec, ra: number, rb: number): { bb: [number, number, number, number]; f: Sdf } => {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    l2 = dx * dx + dy * dy || 1e-9,
    m = Math.max(ra, rb);
  return {
    bb: [Math.min(a.x, b.x) - m, Math.min(a.y, b.y) - m, Math.max(a.x, b.x) + m, Math.max(a.y, b.y) + m],
    f: (x, y) => {
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / l2));
      return ra + (rb - ra) * t - hyp(x - a.x - dx * t, y - a.y - dy * t);
    },
  };
};

export function trace(F: Field, minArea = 4): Vec[][] {
  const { nx, ny, a } = F;
  const val = (i: number, j: number) => a[j * nx + i];
  const H = (i: number, j: number) => j * nx + i,
    V = (i: number, j: number) => nx * ny + j * nx + i;
  const pts = new Map<number, Vec>();
  const links = new Map<number, number[]>();
  const point = (e: number) => {
    let p = pts.get(e);
    if (p) return p;
    const vert = e >= nx * ny,
      k = vert ? e - nx * ny : e,
      i = k % nx,
      j = Math.floor(k / nx);
    const v0 = val(i, j),
      v1 = vert ? val(i, j + 1) : val(i + 1, j);
    const t = Math.max(0, Math.min(1, -v0 / (v1 - v0 || 1e-9)));
    p = vert ? v(F.x0 + i * G, F.y0 + (j + t) * G) : v(F.x0 + (i + t) * G, F.y0 + j * G);
    pts.set(e, p);
    return p;
  };
  const link = (e1: number, e2: number) => {
    for (const [x, y] of [
      [e1, e2],
      [e2, e1],
    ]) {
      const l = links.get(x);
      if (l) l.push(y);
      else links.set(x, [y]);
    }
  };
  for (let j = 0; j < ny - 1; j++)
    for (let i = 0; i < nx - 1; i++) {
      const tl = val(i, j) > 0,
        tr = val(i + 1, j) > 0,
        br = val(i + 1, j + 1) > 0,
        bl = val(i, j + 1) > 0;
      const c = (+tl << 3) | (+tr << 2) | (+br << 1) | +bl;
      if (c === 0 || c === 15) continue;
      const T = H(i, j),
        B = H(i, j + 1),
        L = V(i, j),
        R = V(i + 1, j);
      const mid = (val(i, j) + val(i + 1, j) + val(i + 1, j + 1) + val(i, j + 1)) / 4 > 0;
      switch (c) {
        case 1:
        case 14:
          link(L, B);
          break;
        case 2:
        case 13:
          link(B, R);
          break;
        case 3:
        case 12:
          link(L, R);
          break;
        case 4:
        case 11:
          link(T, R);
          break;
        case 6:
        case 9:
          link(T, B);
          break;
        case 7:
        case 8:
          link(T, L);
          break;
        case 5:
          if (mid) {
            link(T, L);
            link(B, R);
          } else {
            link(T, R);
            link(L, B);
          }
          break;
        case 10:
          if (mid) {
            link(T, R);
            link(L, B);
          } else {
            link(T, L);
            link(B, R);
          }
          break;
      }
    }
  const loops: Vec[][] = [];
  const seen = new Set<number>();
  for (const start of links.keys()) {
    if (seen.has(start)) continue;
    const loop: Vec[] = [];
    let prev = -1,
      cur = start;
    for (let guard = 0; guard < 200000; guard++) {
      seen.add(cur);
      loop.push(point(cur));
      const nexts = links.get(cur) ?? [];
      const nxt = nexts.find((x) => x !== prev && !seen.has(x)) ?? nexts.find((x) => x !== prev);
      if (nxt === undefined || nxt === start) break;
      prev = cur;
      cur = nxt;
    }
    if (loop.length >= 6) loops.push(simplify(loop, 0.04));
  }
  return loops.filter((l) => Math.abs(area(l)) > minArea);
}
function area(p: Vec[]) {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i],
      b = p[(i + 1) % p.length];
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}
function simplify(loop: Vec[], eps: number): Vec[] {
  const rdp = (pts: Vec[]): Vec[] => {
    if (pts.length < 3) return pts;
    const a = pts[0],
      b = pts[pts.length - 1];
    let best = -1,
      bi = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const q = closest(pts[i], a, b),
        d = hyp(pts[i].x - q.x, pts[i].y - q.y);
      if (d > best) {
        best = d;
        bi = i;
      }
    }
    if (best <= eps) return [a, b];
    return [...rdp(pts.slice(0, bi + 1)).slice(0, -1), ...rdp(pts.slice(bi))];
  };
  let far = 0,
    fd = -1;
  for (let i = 0; i < loop.length; i++) {
    const d = hyp(loop[i].x - loop[0].x, loop[i].y - loop[0].y);
    if (d > fd) {
      fd = d;
      far = i;
    }
  }
  const one = rdp(loop.slice(0, far + 1)),
    two = rdp([...loop.slice(far), loop[0]]);
  return [...one.slice(0, -1), ...two.slice(0, -1)];
}

export type Sample = Vec & { hw: number; dx: number; dy: number };
export function along(pts: (Vec & { hw: number })[]): Sample[] {
  const out: Sample[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i],
      b = pts[i + 1],
      L = hyp(b.x - a.x, b.y - a.y);
    const n = Math.max(1, Math.round(L));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      out.push({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        hw: a.hw + (b.hw - a.hw) * t,
        dx: (b.x - a.x) / (L || 1),
        dy: (b.y - a.y) / (L || 1),
      });
    }
  }
  const last = pts[pts.length - 1],
    prev = out[out.length - 1];
  out.push({ ...last, dx: prev?.dx ?? 0, dy: prev?.dy ?? -1 });
  return out;
}
export function curve(ctl: (Vec & { hw: number })[], per = 6): (Vec & { hw: number })[] {
  const at = (i: number) => ctl[Math.max(0, Math.min(ctl.length - 1, i))];
  const out: (Vec & { hw: number })[] = [];
  for (let i = 0; i < ctl.length - 1; i++) {
    const p0 = at(i - 1),
      p1 = at(i),
      p2 = at(i + 1),
      p3 = at(i + 2);
    for (let k = 0; k < per; k++) {
      const t = k / per,
        t2 = t * t,
        t3 = t2 * t;
      const cr = (a: number, b: number, c: number, d: number) =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: cr(p0.x, p1.x, p2.x, p3.x), y: cr(p0.y, p1.y, p2.y, p3.y), hw: p1.hw + (p2.hw - p1.hw) * t });
    }
  }
  out.push(ctl[ctl.length - 1]);
  return out;
}

type Leg = { a: Vec; b: Vec; hw: number };
export type Layout = {
  kind: string;
  path: Sample[];
  legs: Leg[];
  rooms: { c: Vec; r: number }[];
  draw: (F: Field) => void;
  walls?: Wall[];
  bumpers?: Bumper[];
  zones?: Zone[];
  keep?: { c: Vec; r: number }[];
  ramps?: boolean;
  noObstacles?: boolean;
  menu?: readonly string[];
  extra?: number;
};
